import { cycleDayCounter, type CycleDay } from '../../cycle-calendar/cycle-day.js';
import type { CxiDataset, Observation } from '../dataset.types.js';
import { dayInterval } from '../time-alignment.js';
import type { Feature, RelationshipInput, RelationshipSpec } from './relationship-contract.js';

/**
 * The derived features of one relationship (M11.2 Stage B, CXI-022; contract `cxi-features/1`). Pure and deterministic.
 *
 * It states **what is recorded and where it falls**: a cycle day, a phase, whether an event is near another, how many per
 * cycle or month. It compares nothing and concludes nothing (M11.3, M11.4). Every number that shapes a feature comes from
 * the approved relationship. Where something cannot be known, it says so and why; it never fills it in:
 * - a month or year date is never put on a day;
 * - a phase counted back from the next period needs that period to be recorded;
 * - "not near" is said only when an anchor that could make it near can no longer arrive or be missing.
 *
 * The dataset given must be her whole history up to the evaluation date, so that a period before or after the requested
 * window can still anchor an event inside it.
 */
export const FEATURES_CONTRACT = 'cxi-features/1';

export interface DayWindow {
  from: string;
  to: string;
}

export interface InputCounts {
  name: string;
  /** Records of this input dated in the window (to any precision). */
  inWindow: number;
  /** Of those, the ones with a single civil day. */
  withDay: number;
  /** Of those in the window, a month or a year only: no day feature can use them. */
  coarseDate: number;
  /** Records of the domain with no code, which a narrowed input cannot match. */
  uncoded: number;
  /** Of those with a day: the day is the UTC day, no capture zone being recorded. */
  zoneNotCaptured: number;
  /** Laboratory results placed by their report date. */
  reportedDateUsed: number;
}

export type Phase = 'MENSTRUAL' | 'FOLLICULAR' | 'PERIOVULATORY' | 'LUTEAL';
export type NoPhaseReason = 'CYCLE_NOT_COMPLETE' | 'PERIOD_END_NOT_RECORDED' | 'CYCLE_SPANS_PREGNANCY' | 'NO_CYCLE_DAY';

export interface PositionItem {
  id: string;
  day: string;
  cycleDay: number | null;
  periodStart: string | null;
  /** Days from the event to her next recorded period start; null while that is not recorded. */
  daysBeforeNext: number | null;
  /** Start to next start, for a complete cycle. Very long ones usually mean periods were not recorded. */
  cycleLength: number | null;
  reason: CycleDay['reason'] | 'PREGNANCY_STATUS_UNKNOWN';
  spansPregnancy: boolean;
  /** The contraception method recorded as in use that day, if any; it can change what a cycle means. */
  contraception: string | null;
}

export interface PhaseItem extends PositionItem {
  phase: Phase | null;
  noPhase: NoPhaseReason | null;
}

export type Proximity = 'WITHIN' | 'NOT_WITHIN' | 'UNKNOWN';

export interface WindowItem {
  id: string;
  day: string;
  proximity: Proximity;
  /** Days from the anchor to the event (negative: the event came first); the nearest qualifying anchor, else the nearest. */
  offset: number | null;
  anchorId: string | null;
  reason: 'NO_ANCHOR' | 'ANCHOR_MAY_NOT_HAVE_HAPPENED_YET' | 'BEFORE_FIRST_RECORDED_PERIOD' | null;
}

export interface MonthItem {
  month: string;
  count: number;
  /** Whether she recorded anything at all that month: a zero in a month with nothing recorded says nothing. */
  anyRecords: boolean;
  /** The window or the evaluation date covers only part of the month. */
  partial: boolean;
  ids: string[];
}

export interface CycleItem {
  periodStart: string;
  /** null while the cycle is open. */
  length: number | null;
  count: number;
  complete: boolean;
  /** Part of the cycle lies outside the window, so the count is of that part only. */
  partial: boolean;
  ids: string[];
}

export type FeatureResult =
  | { feature: Feature; items: PositionItem[] }
  | { feature: Feature; items: PhaseItem[] }
  | { feature: Feature; items: WindowItem[] }
  | { feature: Feature; months: MonthItem[] }
  | { feature: Feature; cycles: CycleItem[] };

export interface FeatureSet {
  contract: string;
  status: 'COMPUTED' | 'INSUFFICIENT_DATA';
  /** For INSUFFICIENT_DATA: what the relationship asks for and what there is. `input`: she has no such record at all. */
  shortfall: Array<{ of: 'input' | 'events' | 'cycles'; input: string | null; needed: number; have: number }>;
  window: DayWindow;
  inputs: InputCounts[];
  completeCycles: number;
  features: FeatureResult[];
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Event {
  id: string;
  /** null for a month or a year. */
  day: string | null;
  first: string;
  last: string;
  month: string | null;
  flags: Observation['flags'];
  /** The other records that make up this event (a day's drinks added together); they are shown as evidence and counted once. */
  also?: string[];
}

const PREFIX: Readonly<Record<string, string>> = { measurements: 'measurement', 'reproductive-observations': 'reproductive-observation', 'health-events': 'health-event', sleep: 'sleep', activity: 'activity', 'wellbeing-check-ins': 'wellbeing' };

/** A recorded number against the approved relationship's own limit; a record with no number never passes. */
function passes(threshold: NonNullable<RelationshipInput['threshold']>, quantity: Observation['quantity'] | undefined): boolean {
  const value = Number(quantity?.original.value);
  if (!quantity || !Number.isFinite(value)) return false;
  return threshold.op === 'lt' ? value < threshold.value : threshold.op === 'lte' ? value <= threshold.value : threshold.op === 'gt' ? value > threshold.value : value >= threshold.value;
}

/** Whether a record of the input's domain is the one the input names. */
function matches(input: RelationshipInput, record: Pick<Observation, 'kind' | 'code'> & { quantity?: Observation['quantity'] }): boolean {
  if (input.threshold && !passes(input.threshold, record.quantity)) return false;
  if (input.code === null) return true;
  const prefix = PREFIX[input.domain];
  return prefix ? record.kind === `${prefix}.${input.code.toLowerCase()}` : record.code?.code === input.code;
}

const narrowedByTerm = (input: RelationshipInput): boolean => input.code !== null && !PREFIX[input.domain];

/**
 * One event per day she recorded drinks on, holding that day's total in millilitres against the rule's limit (in millilitres). A day with any
 * drink whose amount could not be converted is left out: its total would be too low. A day with nothing recorded is no event: it is unknown.
 */
function drinkingDays(input: RelationshipInput, dataset: CxiDataset): Event[] {
  const days = new Map<string, { ids: string[]; millilitres: number; whole: boolean; flags: Observation['flags'] }>();
  for (const record of dataset.observations) {
    if (record.domain !== 'hydration' || record.time === null || (record.time.precision !== 'DAY' && record.time.precision !== 'DATETIME')) continue;
    const day = days.get(record.time.day!) ?? { ids: [], millilitres: 0, whole: true, flags: [] };
    const litres = record.quantity?.canonical ? Number(record.quantity.canonical.value) : NaN;
    if (Number.isFinite(litres)) day.millilitres += litres * 1000;
    else day.whole = false;
    day.ids.push(record.source.id);
    day.flags = [...new Set([...day.flags, ...record.flags])];
    days.set(record.time.day!, day);
  }
  const out: Event[] = [];
  for (const [day, total] of [...days].sort(([a], [b]) => compare(a, b))) {
    if (input.threshold && (!total.whole || !passes(input.threshold, { original: { value: String(Math.round(total.millilitres)), unit: 'mL' }, canonical: null }))) continue;
    const [id, ...also] = [...total.ids].sort();
    out.push({ id, day, first: day, last: day, month: day.slice(0, 7), flags: total.flags, also });
  }
  return out;
}

/** Every record of an input with a time, in the dataset's own order (by day, then domain, kind and id). */
export function eventsOf(input: RelationshipInput, dataset: CxiDataset): Event[] {
  if (input.domain === 'hydration') return drinkingDays(input, dataset);
  const out: Event[] = [];
  for (const record of dataset.observations) {
    if (record.domain !== input.domain || !matches(input, record) || record.time === null) continue;
    const { first, last } = dayInterval(record.time);
    const day = record.time.precision === 'DAY' || record.time.precision === 'DATETIME' ? record.time.day! : null;
    out.push({ id: record.source.id, day, first, last, month: record.time.precision === 'YEAR' ? null : first.slice(0, 7), flags: record.flags });
  }
  return out;
}

export interface Context {
  window: DayWindow;
  evaluationDate: string;
  /** Recorded period starts up to the evaluation date, one per day, oldest first. */
  starts: Array<{ start: string; end: string | null; recordId: string }>;
  dayOf: (day: string) => CycleDay;
  pregnancyKnown: boolean;
  pregnancies: Array<{ first: string; last: string }>;
  contraception: Array<{ first: string; last: string; method: string }>;
}

export function context(dataset: CxiDataset, window: DayWindow, evaluationDate: string): Context {
  const cycles = dataset.spans
    .filter((span) => span.domain === 'cycles' && span.start?.precision === 'DAY' && span.start.day! <= evaluationDate)
    .map((span) => ({ start: span.start!.day!, end: span.end?.precision === 'DAY' ? span.end.day! : null, recordId: span.source.id }))
    .sort((a, b) => compare(a.start, b.start) || compare(a.recordId, b.recordId));
  const starts = cycles.filter((cycle, i) => i === 0 || cycles[i - 1].start !== cycle.start);

  const interval = (from: Parameters<typeof dayInterval>[0] | null, to: Parameters<typeof dayInterval>[0] | null) =>
    from === null ? null : { first: dayInterval(from).first, last: to ? dayInterval(to).last : evaluationDate };
  const spans = (domain: string) => dataset.spans.filter((span) => span.domain === domain);
  const pregnancies = spans('pregnancy').flatMap((span) => interval(span.start, span.end) ?? []);
  const contraception = spans('contraception').flatMap((span) => {
    // without an end it covers a day only when the record says it is still in use
    const covered = interval(span.start, span.end ?? (span.flags.includes('OPEN_ENDED') ? null : span.start));
    return covered ? [{ ...covered, method: span.category ?? 'OTHER' }] : [];
  });

  return {
    window, evaluationDate, starts,
    dayOf: cycleDayCounter(starts.map((item) => ({ recordId: item.recordId, start: item.start })), {
      today: evaluationDate, pregnancyOngoing: spans('pregnancy').some((span) => span.category === 'ONGOING'),
    }),
    pregnancyKnown: dataset.quality.domains.find((report) => report.domain === 'pregnancy')?.status === 'READ',
    pregnancies,
    contraception: contraception.sort((a, b) => compare(a.first, b.first) || compare(a.method, b.method)),
  };
}

const inside = (day: string, window: DayWindow): boolean => day >= window.from && day <= window.to;

/** The events a day feature is about: those with a day inside the window and not after the evaluation date. */
const subjects = (events: readonly Event[], ctx: Context): Array<Event & { day: string }> =>
  events.filter((event): event is Event & { day: string } => event.day !== null && inside(event.day, ctx.window) && event.day <= ctx.evaluationDate);

export function position(event: Event & { day: string }, ctx: Context): PositionItem {
  const found = ctx.dayOf(event.day);
  const used = ctx.contraception.filter((item) => event.day >= item.first && event.day <= item.last).map((item) => item.method);
  const base = { id: event.id, day: event.day, contraception: used.length ? [...new Set(used)].join(',') : null };
  const nothing = { ...base, cycleDay: null, periodStart: null, daysBeforeNext: null, cycleLength: null, spansPregnancy: false };
  if (found.cycleDay === null) return { ...nothing, reason: found.reason };
  // the open cycle could be a pregnancy she recorded; where that record was not read, it is not assumed to be a cycle
  if (!found.cycleComplete && !ctx.pregnancyKnown) return { ...nothing, reason: 'PREGNANCY_STATUS_UNKNOWN' };
  const next = ctx.starts.find((item) => item.start > found.periodStart)?.start ?? null;
  const end = next ?? event.day;
  return {
    ...base,
    cycleDay: found.cycleDay,
    periodStart: found.periodStart,
    daysBeforeNext: next === null ? null : dayNumber(next) - dayNumber(event.day),
    cycleLength: next === null ? null : dayNumber(next) - dayNumber(found.periodStart),
    reason: null,
    spansPregnancy: ctx.pregnancies.some((item) => item.first < end && item.last >= found.periodStart),
  };
}

export function phase(item: PositionItem, feature: Extract<Feature, { type: 'cycle-phase' }>, ctx: Context): PhaseItem {
  const none = (noPhase: NoPhaseReason): PhaseItem => ({ ...item, phase: null, noPhase });
  const is = (value: Phase): PhaseItem => ({ ...item, phase: value, noPhase: null });
  if (item.cycleDay === null) return none('NO_CYCLE_DAY');
  if (item.spansPregnancy) return none('CYCLE_SPANS_PREGNANCY');
  const cycle = ctx.starts.find((start) => start.start === item.periodStart)!;
  // her recorded bleeding days come first; the start day is bleeding even with no end recorded
  if (item.day === cycle.start || (cycle.end !== null && item.day <= cycle.end)) return is('MENSTRUAL');
  if (item.daysBeforeNext === null) return none('CYCLE_NOT_COMPLETE');
  if (item.daysBeforeNext <= feature.lutealDays) return is('LUTEAL');
  if (feature.periovulatoryDays !== null && item.daysBeforeNext <= feature.lutealDays + feature.periovulatoryDays) return is('PERIOVULATORY');
  // without the period's end, a day after the start cannot be told apart from bleeding
  return cycle.end === null ? none('PERIOD_END_NOT_RECORDED') : is('FOLLICULAR');
}

interface Anchor {
  id: string;
  day: string;
}

/** Anchors by day, the days in order and the identifiers of each day in order: built once, searched for every event. */
interface AnchorIndex {
  days: string[];
  ids: string[][];
}

function indexAnchors(anchors: readonly Anchor[]): AnchorIndex {
  const byDay = new Map<string, string[]>();
  for (const anchor of anchors) byDay.set(anchor.day, [...(byDay.get(anchor.day) ?? []), anchor.id]);
  const days = [...byDay.keys()].sort(compare);
  return { days, ids: days.map((day) => byDay.get(day)!.sort(compare)) };
}

/**
 * The only two anchors that can matter for an event: the closest on or before its day and the closest after it (an event is
 * never its own anchor). One farther off on the same side cannot qualify when the closer one does not.
 */
function neighbours(index: AnchorIndex, day: string, self: string): Anchor[] {
  let low = 0;
  let high = index.days.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (index.days[middle] <= day) low = middle + 1;
    else high = middle;
  }
  const out: Anchor[] = [];
  for (const step of [-1, 1]) {
    for (let at = step === -1 ? low - 1 : low; at >= 0 && at < index.days.length; at += step) {
      const id = index.ids[at].find((item) => item !== self);
      if (id !== undefined) {
        out.push({ id, day: index.days[at] });
        break;
      }
    }
  }
  return out;
}

function proximity(event: Event & { day: string }, anchors: AnchorIndex, feature: Extract<Feature, { type: 'event-window' }>, ctx: Context): WindowItem {
  const offsets = neighbours(anchors, event.day, event.id)
    .map((anchor) => ({ anchorId: anchor.id, offset: dayNumber(event.day) - dayNumber(anchor.day) }))
    // nearest first; the sort is stable and the earlier side comes first, so of two equally near the earlier is taken
    .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset));
  const near = offsets.find((item) => item.offset >= -feature.daysBefore && item.offset <= feature.daysAfter);
  const base = { id: event.id, day: event.day };
  if (near) return { ...base, proximity: 'WITHIN', offset: near.offset, anchorId: near.anchorId, reason: null };

  const nearest = offsets[0] ?? null;
  const unknown = (reason: NonNullable<WindowItem['reason']>): WindowItem => ({ ...base, proximity: 'UNKNOWN', offset: nearest?.offset ?? null, anchorId: nearest?.anchorId ?? null, reason });
  if (nearest === null) return unknown('NO_ANCHOR');
  // an anchor that would make it near may still come
  if (feature.daysBefore > 0 && dayNumber(event.day) + feature.daysBefore > dayNumber(ctx.evaluationDate)) return unknown('ANCHOR_MAY_NOT_HAVE_HAPPENED_YET');
  // or may have come before her records begin
  if (feature.around === 'period-start' && dayNumber(event.day) - feature.daysAfter < dayNumber(ctx.starts[0].start)) return unknown('BEFORE_FIRST_RECORDED_PERIOD');
  return { ...base, proximity: 'NOT_WITHIN', offset: nearest.offset, anchorId: nearest.anchorId, reason: null };
}

function monthSeries(events: readonly Event[], dataset: CxiDataset, ctx: Context): MonthItem[] {
  const last = ctx.window.to < ctx.evaluationDate ? ctx.window.to : ctx.evaluationDate;
  if (ctx.window.from > last) return [];
  const recorded = new Set<string>();
  for (const record of dataset.observations) if (record.time && record.time.precision !== 'YEAR') recorded.add(dayInterval(record.time).first.slice(0, 7));
  for (const span of dataset.spans) if (span.start && span.start.precision !== 'YEAR') recorded.add(dayInterval(span.start).first.slice(0, 7));

  const out: MonthItem[] = [];
  let [year, month] = ctx.window.from.slice(0, 7).split('-').map(Number);
  for (;;) {
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    if (key > last.slice(0, 7)) break;
    const whole = dayInterval({ precision: 'MONTH', month: key });
    const counted = events.filter((event) => event.month === key && event.last >= ctx.window.from && event.first <= last);
    out.push({ month: key, count: counted.length, anyRecords: recorded.has(key), partial: whole.first < ctx.window.from || whole.last > last, ids: counted.map((event) => event.id) });
    [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
  }
  return out;
}

/** The cycles that touch the window, oldest first, with their lengths. */
export function cyclesInWindow(ctx: Context): Array<{ periodStart: string; next: string | null }> {
  return ctx.starts
    .map((item, i) => ({ periodStart: item.start, next: ctx.starts[i + 1]?.start ?? null }))
    .filter((cycle) => cycle.periodStart <= ctx.window.to && (cycle.next === null ? ctx.evaluationDate : cycle.next) > ctx.window.from);
}

function cycleSeries(events: readonly Event[], ctx: Context): CycleItem[] {
  return cyclesInWindow(ctx).map(({ periodStart, next }) => {
    const counted = subjects(events, ctx).filter((event) => event.day >= periodStart && (next === null || event.day < next));
    // the last day of the cycle: the day before the next start, or the evaluation date while it is open
    const lastDayNumber = next === null ? dayNumber(ctx.evaluationDate) : dayNumber(next) - 1;
    const partial = periodStart < ctx.window.from || lastDayNumber > dayNumber(ctx.window.to);
    return { periodStart, length: next === null ? null : dayNumber(next) - dayNumber(periodStart), count: counted.length, complete: next !== null, partial, ids: counted.map((event) => event.id) };
  });
}

/** The features of one runnable relationship over a whole-history dataset. */
export function computeFeatures(spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): FeatureSet {
  const ctx = context(dataset, window, evaluationDate);
  const byName = new Map(spec.inputs.map((input) => [input.name, { input, events: eventsOf(input, dataset) }]));
  const last = window.to < evaluationDate ? window.to : evaluationDate;

  const inputs: InputCounts[] = spec.inputs.map((input) => {
    const { events } = byName.get(input.name)!;
    const within = events.filter((event) => event.last >= window.from && event.first <= last);
    const withDay = subjects(events, ctx);
    return {
      name: input.name,
      inWindow: within.length,
      withDay: withDay.length,
      coarseDate: within.filter((event) => event.day === null).length,
      uncoded: narrowedByTerm(input) ? dataset.observations.filter((record) => record.domain === input.domain && record.code === null).length : 0,
      zoneNotCaptured: withDay.filter((event) => event.flags.includes('ZONE_NOT_CAPTURED')).length,
      reportedDateUsed: within.filter((event) => event.flags.includes('REPORTED_DATE_USED')).length,
    };
  });

  const completeCycles = cyclesInWindow(ctx).filter((cycle) => cycle.next !== null).length;
  // a relationship is about all of its inputs: one that names PCOS says nothing for a history that records no PCOS
  const recorded = [...dataset.observations, ...dataset.spans];
  const shortfall: FeatureSet['shortfall'] = spec.inputs
    .filter((input) => !recorded.some((record) => record.domain === input.domain && matches(input, record)))
    .map((input) => ({ of: 'input' as const, input: input.name, needed: 1, have: 0 }));
  if (spec.minimumEvents !== null) {
    for (const name of new Set(spec.features.map((feature) => feature.of))) {
      const have = subjects(byName.get(name)!.events, ctx).length;
      if (have < spec.minimumEvents) shortfall.push({ of: 'events', input: name, needed: spec.minimumEvents, have });
    }
  }
  if (spec.minimumCycles !== null && completeCycles < spec.minimumCycles) shortfall.push({ of: 'cycles', input: null, needed: spec.minimumCycles, have: completeCycles });

  const base = { contract: FEATURES_CONTRACT, window, inputs, completeCycles };
  if (shortfall.length > 0) return { ...base, status: 'INSUFFICIENT_DATA', shortfall, features: [] };

  const features = spec.features.map((feature): FeatureResult => {
    const { events } = byName.get(feature.of)!;
    switch (feature.type) {
      case 'cycle-position':
        return { feature, items: subjects(events, ctx).map((event) => position(event, ctx)) };
      case 'cycle-phase':
        return { feature, items: subjects(events, ctx).map((event) => phase(position(event, ctx), feature, ctx)) };
      case 'event-window': {
        const anchors: Anchor[] = feature.around === 'period-start'
          ? ctx.starts.map((item) => ({ id: item.recordId, day: item.start }))
          : byName.get(feature.around)!.events.flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [{ id: event.id, day: event.day }] : []));
        const indexed = indexAnchors(anchors);
        return { feature, items: subjects(events, ctx).map((event) => proximity(event, indexed, feature, ctx)) };
      }
      case 'series':
        return feature.per === 'month' ? { feature, months: monthSeries(events, dataset, ctx) } : { feature, cycles: cycleSeries(events, ctx) };
    }
  });
  return { ...base, status: 'COMPUTED', shortfall, features };
}
