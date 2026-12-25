import type { CxiDataset } from '../dataset.types.js';
import type { Analysis } from './analysis-contract.js';
import { eventStarts, insideDays, wholePeriods } from './analysis-inputs.js';
import { context, eventsOf, type Context, type DayWindow } from './features.js';
import type { RelationshipSpec } from './relationship-contract.js';

/**
 * What must hold before anything is said about a window of her cycle (M11.5 stage A). Pure and deterministic; every
 * number is the relationship's.
 *
 * - **Logging (G4).** A day with no entry is unknown, not a day without the symptom. Unless she was also logging away
 *   from the window, nothing is said about it.
 * - **Both halves (G9).** A pattern is stated only if it is in her earlier and her later cycles.
 * - **The count (G1).** In how many cycles the window held an event, out of how many could be told.
 */
export type WindowAnalysis = Extract<Analysis, { type: 'exposure' | 'recurrence' }>;

/** The records she enters day by day. A laboratory report or a hospital visit is not a sign she was logging that day. */
export const LOGGED_DOMAINS = ['symptoms', 'medication-doses', 'medication-reactions', 'measurements', 'reproductive-observations', 'migraine-episodes', 'pain-details'] as const;

export type Shortfall = 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW' | 'TOO_FEW_CYCLES_PER_HALF';

/** One cycle as the gates see it: its days inside and outside the window, what she logged and what happened. */
export interface CycleTally {
  /** The first day of the cycle. */
  start: string;
  days: number;
  daysIn: number;
  loggedIn: number;
  loggedOut: number;
  events: number;
  eventsIn: number;
}

export interface HalfCount {
  cycles: number;
  withEvent: number;
}

export interface Recurrence {
  /** The times the window came round: menstruations, or cycles for a phase. */
  cycles: number;
  withEvent: number;
  earlier: HalfCount;
  later: HalfCount;
  /** Cycles with no entry of any kind on the window's days: unknown, though they count among the cycles. */
  nothingLogged: number;
  stated: boolean;
}

const DAY_MS = 86_400_000;
const num = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;

export function loggedDays(dataset: CxiDataset, evaluationDate: string): Set<number> {
  const days = new Set<number>();
  for (const record of dataset.observations) {
    if (!(LOGGED_DOMAINS as readonly string[]).includes(record.domain)) continue;
    const time = record.time;
    if (time && (time.precision === 'DAY' || time.precision === 'DATETIME') && time.day! <= evaluationDate) days.add(num(time.day!));
  }
  return days;
}

/**
 * Her whole cycles without a recorded pregnancy, oldest first, as the window analyses count them. The window test counts
 * runs of event days by their first day (D11); the recurrence count asks only whether any event day falls in the window.
 */
export function cycleTallies(analysis: WindowAnalysis, spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): CycleTally[] {
  const ctx: Context = context(dataset, window, evaluationDate);
  const input = spec.inputs.find((item) => item.name === analysis.of)!;
  const days = eventsOf(input, dataset).flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [event.day] : []));
  const events = new Set(eventStarts(days, analysis.type === 'exposure' ? spec.episodeFreeDays : null));
  const logged = loggedDays(dataset, evaluationDate);
  const out: CycleTally[] = [];
  for (const cycle of wholePeriods('cycle', ctx.starts.map((item) => item.start), window, evaluationDate)) {
    if (ctx.pregnancies.some((item) => num(item.first) <= cycle.last && num(item.last) >= cycle.first)) continue;
    const inside = insideDays(analysis.window, analysis.of, cycle, ctx);
    if (inside === null) continue;
    const tally: CycleTally = { start: new Date(cycle.first * DAY_MS).toISOString().slice(0, 10), days: 0, daysIn: 0, loggedIn: 0, loggedOut: 0, events: 0, eventsIn: 0 };
    inside.forEach((isInside, offset) => {
      const day = cycle.first + offset;
      tally.days += 1;
      tally.daysIn += isInside ? 1 : 0;
      if (logged.has(day)) tally[isInside ? 'loggedIn' : 'loggedOut'] += 1;
      if (events.has(day)) {
        tally.events += 1;
        tally.eventsIn += isInside ? 1 : 0;
      }
    });
    out.push(tally);
  }
  return out;
}

/** One time the window came round: a menstruation for a window around period starts, a cycle for a phase. */
export interface Occasion {
  /** The period start the window is about, or the first day of the cycle for a phase. */
  start: string;
  /** An event is recorded on a day of the window. */
  hit: boolean;
  /** Any entry at all on a day of the window. */
  logged: boolean;
}

/**
 * The times the window came round and can be told, oldest first. A window around period starts is counted **once for each
 * menstruation**: the days before a period and its first days are one window, not parts of two cycles. It counts when it
 * has passed, the days before it follow an earlier recorded period, and no recorded pregnancy touches it.
 */
export function occasionsOf(analysis: WindowAnalysis, spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): Occasion[] {
  const shape = analysis.window;
  if ('phase' in shape) {
    return cycleTallies(analysis, spec, dataset, window, evaluationDate).map((tally) => ({ start: tally.start, hit: tally.eventsIn > 0, logged: tally.loggedIn > 0 || tally.eventsIn > 0 }));
  }
  const ctx = context(dataset, window, evaluationDate);
  const input = spec.inputs.find((item) => item.name === analysis.of)!;
  const events = new Set(eventsOf(input, dataset).flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [num(event.day)] : [])));
  const logged = loggedDays(dataset, evaluationDate);
  const from = num(window.from);
  const to = Math.min(num(window.to), num(evaluationDate));
  return ctx.starts.flatMap((item, index) => {
    const first = num(item.start) - shape.daysBefore;
    const last = num(item.start) + shape.daysAfter;
    if (first < from || last > to || (shape.daysBefore > 0 && index === 0)) return [];
    if (ctx.pregnancies.some((pregnancy) => num(pregnancy.first) <= last && num(pregnancy.last) >= first)) return [];
    const days = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
    const hit = days.some((day) => events.has(day));
    return [{ start: item.start, hit, logged: hit || days.some((day) => logged.has(day)) }];
  });
}

const total = (tallies: readonly CycleTally[], field: Exclude<keyof CycleTally, 'start'>) => tallies.reduce((sum, tally) => sum + tally[field], 0);

/** Her earlier cycles and her later ones; with an odd number the later half has one more. */
export function halvesOf<T>(items: readonly T[]): [T[], T[]] {
  const middle = Math.floor(items.length / 2);
  return [items.slice(0, middle), items.slice(middle)];
}

/** Why nothing may be said yet, or null. */
export function shortfallOf(analysis: WindowAnalysis, tallies: readonly CycleTally[], occasions: number = tallies.length): Shortfall | null {
  if (Math.floor(occasions / 2) < analysis.halves.minCycles) return 'TOO_FEW_CYCLES_PER_HALF';
  const daysIn = total(tallies, 'daysIn');
  const daysOut = total(tallies, 'days') - daysIn;
  const inside = daysIn ? total(tallies, 'loggedIn') / daysIn : 0;
  const outside = daysOut ? total(tallies, 'loggedOut') / daysOut : 0;
  const { minOutsideShare, minOutsideToInside } = analysis.coverage;
  return outside < minOutsideShare || (inside > 0 && outside / inside < minOutsideToInside) ? 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW' : null;
}

/** Whether each half of her cycles leans the same way as the whole: more (`1`) or fewer (`-1`) events in the window than its share of days. */
export function seenInBothHalves(tallies: readonly CycleTally[], direction: 1 | -1): boolean {
  return halvesOf(tallies).every((half) => {
    const events = total(half, 'events');
    if (events === 0) return false;
    // compared as whole numbers: events inside x days, against days inside x events
    return Math.sign(total(half, 'eventsIn') * total(half, 'days') - total(half, 'daysIn') * events) === direction;
  });
}

/** A verdict the window test gave for the whole of her history that one half of it does not show (G9). */
export const NOT_IN_BOTH = 'NOT_SEEN_IN_BOTH_HALVES';

/** The window test's verdict stands only if each half of her cycles leans the same way. */
export function inBothHalves<T extends object>(result: T, tallies: readonly CycleTally[]): T {
  const { verdict } = result as { verdict?: unknown };
  const direction = verdict === 'MORE_THAN_EXPECTED' ? 1 : verdict === 'LESS_THAN_EXPECTED' ? -1 : null;
  return direction === null || seenInBothHalves(tallies, direction) ? result : { ...result, verdict: NOT_IN_BOTH };
}

export function recurrenceOf(analysis: Extract<Analysis, { type: 'recurrence' }>, occasions: readonly Occasion[]): Recurrence {
  const count = (half: readonly Occasion[]): HalfCount => ({ cycles: half.length, withEvent: half.filter((occasion) => occasion.hit).length });
  const [earlier, later] = halvesOf(occasions).map(count);
  const reaches = (half: HalfCount) => half.cycles > 0 && half.withEvent * analysis.atLeast.of >= analysis.atLeast.cycles * half.cycles;
  return {
    ...count(occasions),
    earlier,
    later,
    nothingLogged: occasions.filter((occasion) => !occasion.logged).length,
    stated: occasions.length >= analysis.atLeast.of && reaches(earlier) && reaches(later),
  };
}
