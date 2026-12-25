import type { CxiDataset, DatasetHeader, NormalisedRecord, Observation, ObservationFlag, Placement, QualityBlock, SourceRow, Span, TimePoint } from './dataset.types.js';
import { MAX_OBSERVATIONS } from './cross-condition.constants.js';
import type { ExtractedDomain } from './cross-condition-data-layer.service.js';
import { dayInterval, firstTime, type ReadTime, type TimeSource } from './time-alignment.js';

/**
 * Alignment (M11.1 Stage C, plan D8, D10, CXI-021): puts each normalised record in time, keeps spans as spans, leaves out
 * what has no usable date or lies wholly outside the window (and counts both), cuts at the limit, and orders the result so
 * it does not depend on the order the rows were read. Pure: the evaluation date is an argument.
 *
 * Rules, all of them without guessing:
 * - A record is placed by the first of its date sources that gives a time (a stated priority); a month or year stays a
 *   period and is placed by overlap, never given a day.
 * - A state (what describes her rather than an event) is never cut by the window or the limit; it has a time or none.
 * - At the limit the **newest** are kept (owner, 2026-12-12). How new an entry is, is the last day it reaches, not the day
 *   it began, so a condition or a medication course still going on is never cut for having started long ago. Whole days
 *   are cut from the oldest, so everything that reaches into the effective window is in the dataset.
 * - A span with an end is that interval. Without an end, the record's own status decides: ongoing (`OPEN_ENDED`, it extends
 *   to the evaluation date), or not (`END_NOT_RECORDED`, it is a point at its start). It is never closed by guessing.
 * - A span with no start is placed only when it has an end, or is ongoing and the window reaches the evaluation date.
 */
interface DomainTime {
  start: readonly TimeSource[];
  end?: readonly TimeSource[];
  /** Whether the record itself says the span has not ended. */
  ongoing?: (row: SourceRow) => boolean;
  /** A state that says nothing without a date or a controlled value (an empty profile) is left out as unusable. */
  needsContent?: boolean;
}

const partial = (field: string, flag?: ObservationFlag): TimeSource => ({ kind: 'partial', field, ...(flag ? { flag } : {}) });
const statusIn = (...statuses: string[]) => (row: SourceRow): boolean => typeof row.status === 'string' && statuses.includes(row.status);

export const DOMAIN_TIME: Readonly<Record<string, DomainTime>> = {
  profile: { start: [{ kind: 'day', column: 'birthDate' }], needsContent: true },
  goals: { start: [{ kind: 'instant', column: 'createdAt' }] },
  conditions: { start: [partial('diagnosed')], end: [partial('resolved')], ongoing: statusIn('ACTIVE', 'MANAGED', 'UNDER_INVESTIGATION') },
  symptoms: { start: [partial('started')], end: [partial('ended')] },
  // a detail is when its symptom entry says
  'migraine-episodes': { start: [partial('started')], end: [partial('ended')] },
  'pain-details': { start: [partial('started')], end: [partial('ended')] },
  medications: { start: [partial('started')], end: [partial('ended')], ongoing: statusIn('ACTIVE', 'PAUSED') },
  'medication-schedules': {
    start: [{ kind: 'instant', column: 'startsAt', zone: 'timezone' }], end: [{ kind: 'instant', column: 'endsAt', zone: 'timezone' }], ongoing: (row) => row.isActive === true,
  },
  // a dose is when it was taken; a dose never taken is placed where it was due
  'medication-doses': { start: [{ kind: 'instant', column: 'takenAt' }, { kind: 'instant', column: 'scheduledFor' }] },
  'medication-reactions': { start: [partial('started')], end: [partial('ended')] },
  measurements: { start: [partial('measured')] },
  // a result is when it was collected; one with only a report date is placed there and says so
  'laboratory-results': { start: [partial('collected'), partial('reported', 'REPORTED_DATE_USED')] },
  cycles: { start: [{ kind: 'day', column: 'periodStart' }], end: [{ kind: 'day', column: 'periodEnd' }] },
  'reproductive-observations': { start: [{ kind: 'day', column: 'observedOn' }] },
  'reproductive-history': { start: [partial('menarche')], needsContent: true },
  contraception: { start: [partial('started')], end: [partial('ended')], ongoing: (row) => row.isCurrent === true },
  pregnancy: { start: [partial('started')], end: [partial('ended')], ongoing: statusIn('ONGOING') },
  'health-events': { start: [partial('occurred')], end: [partial('ended')] },
  // H1: her own lifestyle records
  sleep: { start: [partial('started')], end: [partial('ended')] },
  activity: { start: [partial('started')] },
  hydration: { start: [partial('occurred')] },
  'wellbeing-check-ins': { start: [partial('occurred')] },
  allergies: { start: [partial('onset')] },
  'family-history': { start: [] },
};

const ZERO_DAY = '0000-00-00';
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const uniqueSorted = (flags: Iterable<ObservationFlag>): ObservationFlag[] => [...new Set(flags)].sort(compare);

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

interface Entry {
  domain: string;
  /** The first day it can be placed on, only to order; ZERO_DAY when it starts before anything known. */
  sortDay: string;
  /** The last day it reaches, only to decide what is newest when the limit cuts. */
  lastDay: string;
  isState: boolean;
  observation?: Observation;
  span?: Span;
}

type Outcome = { place: 'ENTRY'; entry: Entry } | { place: 'UNUSABLE' } | { place: 'OUTSIDE' };

const overlaps = (first: string, last: string, window: { from: string; to: string }) => first <= window.to && last >= window.from;

const shown = (read: ReadTime | null): TimePoint | null => (read ? read.point : null);

function placeOne(
  domainKey: string, kind: 'RECORD' | 'SPAN' | 'STATE', row: SourceRow, record: NormalisedRecord,
  window: { from: string; to: string }, evaluationDate: string,
): Outcome {
  const spec = DOMAIN_TIME[domainKey];
  if (!spec) throw new Error(`No date rules for domain ${domainKey}`);
  const start = firstTime(row, spec.start);
  const end = spec.end ? firstTime(row, spec.end) : null;
  const flags = new Set<ObservationFlag>(record.flags);
  for (const read of [start, end]) for (const flag of read?.flags ?? []) flags.add(flag);

  const common = {
    domain: record.domain, kind: record.kind, label: record.label, code: record.code, category: record.category, qualifiers: record.qualifiers, links: record.links,
    source: record.source, provenance: record.provenance,
  };

  if (kind === 'SPAN') {
    const ongoing = spec.ongoing?.(row) === true;
    if (start === null) flags.add('START_NOT_RECORDED');
    if (end === null) flags.add(ongoing ? 'OPEN_ENDED' : 'END_NOT_RECORDED');
    let first: string;
    let last: string;
    if (start !== null) {
      const interval = dayInterval(start.point);
      first = interval.first;
      last = end !== null ? dayInterval(end.point).last : ongoing ? (evaluationDate > interval.last ? evaluationDate : interval.last) : interval.last;
    } else if (end !== null) {
      first = ZERO_DAY;
      last = dayInterval(end.point).last;
    } else if (ongoing && window.to >= evaluationDate) {
      first = ZERO_DAY;
      last = evaluationDate;
    } else {
      return { place: 'UNUSABLE' };
    }
    if (!overlaps(first, last, window)) return { place: 'OUTSIDE' };
    const span: Span = { ...common, start: shown(start), end: shown(end), flags: uniqueSorted(flags) };
    return { place: 'ENTRY', entry: { domain: domainKey, sortDay: first, lastDay: last, isState: false, span } };
  }

  if (kind === 'STATE') {
    if (spec.needsContent && start === null && Object.keys(record.qualifiers).length === 0) return { place: 'UNUSABLE' };
    const observation: Observation = { ...common, quantity: record.quantity, code: record.code, time: shown(start), flags: uniqueSorted(flags) };
    return { place: 'ENTRY', entry: { domain: domainKey, sortDay: start ? dayInterval(start.point).first : ZERO_DAY, lastDay: ZERO_DAY, isState: true, observation } };
  }

  if (start === null) return { place: 'UNUSABLE' };
  const interval = dayInterval(start.point);
  if (!overlaps(interval.first, interval.last, window)) return { place: 'OUTSIDE' };
  const observation: Observation = {
    ...common, quantity: record.quantity, time: start.point, ...(end ? { ended: end.point } : {}), flags: uniqueSorted(flags),
  };
  return { place: 'ENTRY', entry: { domain: domainKey, sortDay: interval.first, lastDay: interval.last, isState: false, observation } };
}

const idOf = (entry: Entry): string => (entry.observation ?? entry.span)!.source.id;
const kindOf = (entry: Entry): string => (entry.observation ?? entry.span)!.kind;
export const entryOrder = (a: Entry, b: Entry): number =>
  compare(a.sortDay, b.sortDay) || compare(a.domain, b.domain) || compare(kindOf(a), kindOf(b)) || compare(idOf(a), idOf(b));

const emptyPlacement = (): Placement => ({ included: 0, outsideWindow: 0, unusableDate: 0, cutByLimit: 0, precisions: {}, first: null, last: null });

export interface AlignmentInput {
  header: DatasetHeader;
  domains: readonly ExtractedDomain[];
  /** For tests; the contract's limit by default. */
  limit?: number;
}

/**
 * The dataset minus its fingerprint: every record placed, counted, ordered and cut. `quality.domains` is the extraction's
 * own report; the placement of what was kept is added beside it.
 */
export function align(input: AlignmentInput): CxiDataset {
  const { header } = input;
  const limit = input.limit ?? MAX_OBSERVATIONS;
  const { window, evaluationDate } = header;
  const placement: Record<string, Placement> = {};
  const entries: Entry[] = [];

  for (const extracted of input.domains) {
    if (extracted.report.status !== 'READ') continue;
    const key = extracted.report.domain;
    const stats = (placement[key] = emptyPlacement());
    (extracted.timed ?? extracted.rows).forEach((row, index) => {
      const record = extracted.records[index];
      const outcome = placeOne(key, record.shape, row, record, window, evaluationDate);
      if (outcome.place === 'UNUSABLE') stats.unusableDate++;
      else if (outcome.place === 'OUTSIDE') stats.outsideWindow++;
      else entries.push(outcome.entry);
    });
  }

  entries.sort(entryOrder);

  // the limit: the newest are kept, whole days are cut from the oldest; a state is never cut
  const states = entries.filter((entry) => entry.isState).length;
  const timed = entries.filter((entry) => !entry.isState);
  const budget = Math.max(0, limit - states);
  let kept = timed;
  let effectiveFrom = window.from;
  const truncated = timed.length > budget;
  if (truncated) {
    // newest first; within a day, the fixed order
    const newest = [...timed].sort((a, b) => compare(b.lastDay, a.lastDay) || entryOrder(a, b));
    let count = 0;
    for (let i = 0; i < newest.length; ) {
      let j = i;
      while (j < newest.length && newest[j].lastDay === newest[i].lastDay) j++;
      if (count + (j - i) > budget) {
        const cutDay = newest[i].lastDay;
        // even the newest day alone is over the limit: keep what fits of it, in order, and cover from that day
        kept = count === 0 ? newest.slice(0, budget) : newest.slice(0, i);
        const from = count === 0 ? cutDay : nextDay(cutDay);
        // a month or year can reach past the window, so the covered window never starts after the one asked for ends
        effectiveFrom = from > window.to ? window.to : from < window.from ? window.from : from;
        break;
      }
      count += j - i;
      i = j;
    }
  }
  const keptSet = new Set(kept);
  const final = entries.filter((entry) => entry.isState || keptSet.has(entry));
  for (const entry of entries) if (!entry.isState && !keptSet.has(entry)) placement[entry.domain].cutByLimit++;

  const observations: Observation[] = [];
  const spans: Span[] = [];
  for (const entry of final) {
    const stats = placement[entry.domain];
    stats.included++;
    const points = entry.observation ? [entry.observation.time] : [entry.span!.start, entry.span!.end];
    for (const point of points) if (point) stats.precisions[point.precision] = (stats.precisions[point.precision] ?? 0) + 1;
    const extent = entry.observation ? entry.observation.time : entry.span!.start;
    if (extent) {
      const interval = dayInterval(extent);
      if (stats.first === null || interval.first < stats.first) stats.first = interval.first;
      if (stats.last === null || interval.last > stats.last) stats.last = interval.last;
    }
    if (entry.observation) observations.push(entry.observation);
    else spans.push(entry.span!);
  }

  const quality: QualityBlock = {
    domains: input.domains.map((domain) => domain.report),
    placement,
    effectiveWindow: { from: effectiveFrom, to: window.to },
    duplicates: { excludedByReader: true, counted: false },
    truncated,
    unusableDates: Object.values(placement).reduce((sum, item) => sum + item.unusableDate, 0),
  };
  return { header, observations, spans, quality };
}
