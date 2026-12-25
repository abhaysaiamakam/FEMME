import type { CxiDataset, Observation } from '../dataset.types.js';
import type { Analysis, ChangeKind } from './analysis-contract.js';
import { insideDays, wholePeriods } from './analysis-inputs.js';
import { loggedDays, type Occasion } from './analysis-gates.js';
import { context, eventsOf, type DayWindow } from './features.js';
import { parseInput, type RelationshipSpec } from './relationship-contract.js';

/**
 * What surrounds a finding (M11.5 stage B): her cycle lengths, what happened before and since a change she recorded, what
 * else she recorded on the same days, and how much of it was entered at the time. All counts, all deterministic. None of
 * it says that one thing made another happen, that anything got better or worse, or that a medicine works.
 */
const DAY_MS = 86_400_000;
const num = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const YEAR_DAYS = 365;

export interface CycleLengths {
  /** Whole cycles without a recorded pregnancy. */
  cycles: number;
  shorter: number;
  longer: number;
  shortest: number | null;
  longest: number | null;
  /** Periods recorded as starting in the last year; null until her records reach back that far. */
  startsInLastYear: number | null;
}

export function cycleLengthsOf(analysis: Extract<Analysis, { type: 'cycle-lengths' }>, dataset: CxiDataset, window: DayWindow, evaluationDate: string): CycleLengths {
  const ctx = context(dataset, window, evaluationDate);
  const starts = ctx.starts.map((item) => item.start);
  const lengths = wholePeriods('cycle', starts, window, evaluationDate)
    .filter((cycle) => !ctx.pregnancies.some((item) => num(item.first) <= cycle.last && num(item.last) >= cycle.first))
    .map((cycle) => cycle.last - cycle.first + 1);
  const yearAgo = num(evaluationDate) - YEAR_DAYS;
  return {
    cycles: lengths.length,
    shorter: lengths.filter((length) => length < analysis.shorterThan).length,
    longer: lengths.filter((length) => length > analysis.longerThan).length,
    shortest: lengths.length ? Math.min(...lengths) : null,
    longest: lengths.length ? Math.max(...lengths) : null,
    startsInLastYear: starts.length && num(starts[0]) <= yearAgo ? starts.filter((start) => num(start) > yearAgo).length : null,
  };
}

/** The days a change of this kind is recorded as starting, one of each, oldest first. A month or a year is not a day. */
export function changeDays(kind: ChangeKind, dataset: CxiDataset, evaluationDate: string): Array<{ day: string; id: string; table: string }> {
  const found = dataset.spans
    .filter((span) => span.domain === kind && span.start?.precision === 'DAY' && span.start.day! <= evaluationDate)
    .map((span) => ({ day: span.start!.day!, id: span.source.id, table: span.source.table }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
  return found.filter((item, index) => index === 0 || found[index - 1].day !== item.day);
}

export interface Span {
  days: number;
  loggedDays: number;
  eventDays: number;
}

export type BeforeAfterItem =
  | { on: string; before: Span; since: Span }
  | { on: string; reason: 'NOT_LOGGING_AROUND_CHANGE' | 'TOO_SOON_OR_TOO_EARLY' };

export function beforeAfterOf(analysis: Extract<Analysis, { type: 'before-after' }>, spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): BeforeAfterItem[] {
  const input = spec.inputs.find((item) => item.name === analysis.of)!;
  const events = new Set(eventsOf(input, dataset).flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [num(event.day)] : [])));
  const logged = loggedDays(dataset, evaluationDate);
  const span = (first: number): Span => {
    const days = Array.from({ length: analysis.days }, (_, offset) => first + offset);
    return { days: analysis.days, loggedDays: days.filter((day) => logged.has(day) || events.has(day)).length, eventDays: days.filter((day) => events.has(day)).length };
  };
  return changeDays(analysis.change, dataset, evaluationDate).map(({ day }): BeforeAfterItem => {
    const at = num(day);
    // both periods must have passed, and hers must have begun before the earlier one
    if (at + analysis.days - 1 > num(evaluationDate) || at - analysis.days < num(window.from)) return { on: day, reason: 'TOO_SOON_OR_TOO_EARLY' };
    const before = span(at - analysis.days);
    const since = span(at);
    // fewer entries on one side would look like fewer events
    return Math.min(before.loggedDays, since.loggedDays) / analysis.days < analysis.minLoggedShare ? { on: day, reason: 'NOT_LOGGING_AROUND_CHANGE' } : { on: day, before, since };
  });
}

export interface ChangeSplit {
  change: ChangeKind;
  on: string;
  before: { cycles: number; withEvent: number };
  since: { cycles: number; withEvent: number };
}

/** A recurrence count divided at each change (G11): the windows before that day and those from it on. */
export function changeSplits(kinds: readonly ChangeKind[], occasions: readonly Occasion[], dataset: CxiDataset, evaluationDate: string): ChangeSplit[] {
  const count = (items: readonly Occasion[]) => ({ cycles: items.length, withEvent: items.filter((item) => item.hit).length });
  return kinds.flatMap((change) =>
    changeDays(change, dataset, evaluationDate).flatMap(({ day }) => {
      const before = occasions.filter((item) => item.start < day);
      const since = occasions.filter((item) => item.start >= day);
      // a change with nothing on one side divides nothing
      return before.length && since.length ? [{ change, on: day, before: count(before), since: count(since) }] : [];
    }),
  );
}

export interface AlsoRecorded {
  name: string;
  status: 'COUNTED' | 'NOT_PERMITTED';
  /** Days of the windows with such a record, out of all window days; the same for the other days of those cycles. */
  inWindow: { daysWith: number; days: number } | null;
  outside: { daysWith: number; days: number } | null;
}

/** What else she recorded on the days a window analysis looks at (G10): only the records the relationship names. */
export function alsoRecordedOf(analysis: Extract<Analysis, { type: 'exposure' | 'recurrence' }>, dataset: CxiDataset, window: DayWindow, evaluationDate: string): AlsoRecorded[] {
  const ctx = context(dataset, window, evaluationDate);
  const cycles = wholePeriods('cycle', ctx.starts.map((item) => item.start), window, evaluationDate)
    .filter((cycle) => !ctx.pregnancies.some((item) => num(item.first) <= cycle.last && num(item.last) >= cycle.first))
    .flatMap((cycle) => {
      const inside = insideDays(analysis.window, analysis.of, cycle, ctx);
      return inside ? [inside.map((isInside, offset) => ({ day: cycle.first + offset, isInside }))] : [];
    })
    .flat();
  return (analysis.alsoRecorded ?? []).map((name): AlsoRecorded => {
    const read = parseInput(name);
    if ('problem' in read) return { name, status: 'NOT_PERMITTED', inWindow: null, outside: null };
    if (dataset.quality.domains.find((report) => report.domain === read.domain)?.status !== 'READ') return { name, status: 'NOT_PERMITTED', inWindow: null, outside: null };
    const days = new Set(eventsOf(read, dataset).flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [num(event.day)] : [])));
    const side = (isInside: boolean) => {
      const of = cycles.filter((item) => item.isInside === isInside);
      return { daysWith: of.filter((item) => days.has(item.day)).length, days: of.length };
    };
    return { name, status: 'COUNTED', inWindow: side(true), outside: side(false) };
  });
}

export interface OnTime {
  name: string;
  counted: number;
  /** Of those, the ones entered within the stated days of the day they are about. */
  onTime: number;
  /** Those for which when they were entered is not known. */
  unknown: number;
}

/** How much of each input was written down at the time rather than remembered later (G7). */
export function onTimeOf(spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string, recorded: ReadonlyMap<string, string>): OnTime[] | null {
  const within = spec.recordedWithinDays;
  if (within === null) return null;
  const byId = new Map<string, Observation>(dataset.observations.map((record) => [`${record.source.table}:${record.source.id}`, record]));
  return spec.inputs.flatMap((input) => {
    const days = new Map(eventsOf(input, dataset).flatMap((event) => (event.day !== null && event.day >= window.from && event.day <= evaluationDate ? [[event.id, event.day] as const] : [])));
    if (!days.size) return [];
    const result: OnTime = { name: input.name, counted: days.size, onTime: 0, unknown: 0 };
    for (const [key, record] of byId) {
      const day = record.domain === input.domain ? days.get(record.source.id) : undefined;
      if (day === undefined) continue;
      const entered = recorded.get(key);
      if (!entered) {
        result.unknown += 1;
        continue;
      }
      // the day of entry in the zone the record was captured in, else UTC
      const enteredDay = localDay(entered, record.time?.zone);
      if (num(enteredDay) - num(day) <= within) result.onTime += 1;
    }
    return [result];
  });
}

function localDay(instant: string, zone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
  } catch {
    return instant.slice(0, 10);
  }
}
