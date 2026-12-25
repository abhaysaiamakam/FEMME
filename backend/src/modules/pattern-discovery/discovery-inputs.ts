import type { CxiDataset } from '../cross-condition/dataset.types.js';
import { loggedDays } from '../cross-condition/relationship/analysis-gates.js';
import { context, eventsOf, type DayWindow } from '../cross-condition/relationship/features.js';
import type { DiscoverySpec, SearchMode } from './discovery-contract.js';

/**
 * Her aligned dataset as the numbers the search needs (M11.6 stage B): **day numbers only**, things by position. Nothing
 * here carries a name, a word, an identifier or a date. A day she logged nothing is absent, never a day without
 * something; days of a recorded pregnancy are listed to be left out. Pure.
 */
export interface DiscoveryNumbers {
  logged: number[];
  things: number[][];
  period_starts: number[];
  excluded: number[];
  as_of: number;
  mode: SearchMode;
}

const DAY_MS = 86_400_000;
const num = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;

const ascending = (days: Iterable<number>): number[] => [...new Set(days)].sort((a, b) => a - b);

/**
 * `lastPeriodOn` is what she stated when she said her periods have stopped; it goes with the mode PAST_MENOPAUSE. For a
 * woman who records her periods, days are also left out after a pregnancy ends and under a hormonal method of
 * contraception, as the definition says.
 */
export function discoveryNumbers(spec: DiscoverySpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string, mode: SearchMode, lastPeriodOn: string | null): DiscoveryNumbers {
  const origin = num(window.from);
  const relative = (days: Iterable<number>) => ascending(days).map((day) => day - origin);
  const ctx = context(dataset, window, evaluationDate);
  const starts = ctx.starts.map((item) => num(item.start));
  const last = num(evaluationDate);

  const excluded: number[] = [];
  const leave = (from: number, to: number) => {
    for (let day = Math.max(from, origin); day <= Math.min(to, last); day += 1) excluded.push(day);
  };
  const after = mode === 'CYCLING' ? spec.cycling!.daysAfterPregnancy : 0;
  for (const pregnancy of ctx.pregnancies) leave(num(pregnancy.first), num(pregnancy.last) + after);
  if (mode === 'CYCLING') {
    for (const method of ctx.contraception) if (spec.cycling!.hormonalMethods.includes(method.method)) leave(num(method.first), num(method.last));
  }

  return {
    logged: relative(loggedDays(dataset, evaluationDate)).filter((day) => day >= 0),
    things: spec.inputs.map((input) => relative(eventsOf(input, dataset).flatMap((event) => (event.day !== null && event.day >= window.from && event.day <= evaluationDate ? [num(event.day)] : [])))),
    period_starts: relative(mode === 'PAST_MENOPAUSE' && lastPeriodOn !== null ? [...starts, num(lastPeriodOn)] : starts),
    excluded: relative(excluded),
    as_of: last - origin,
    mode,
  };
}

/** The days from one recorded period start to the next, where that is no longer than `longest` and lies within the days searched. */
export function insideCycles(starts: readonly number[], longest: number, first: number, end: number): Set<number> {
  const days = new Set<number>();
  for (let i = 1; i < starts.length; i += 1) {
    const [a, b] = [starts[i - 1], starts[i]];
    if (b - a <= longest && a >= first && b <= end) for (let day = a; day < b; day += 1) days.add(day);
  }
  return days;
}

/** The first day of each spell, as the service counts them: a day with none of it on the `free` days before. */
export function onsets(days: readonly number[], free: number): number[] {
  const ordered = ascending(days);
  return ordered.filter((day, index) => index === 0 || day - ordered[index - 1] > free);
}

export interface Rebuilt {
  /** The days searched: logged, outside a recorded pregnancy, within the days the service used. */
  searched: number[];
  /** The first day of each spell of each thing, on the days searched. */
  spells: number[][];
}

/** What a search counted, so that a finding can be added up again from what it keeps (amendment 2, B6). */
export function counted(numbers: DiscoveryNumbers, firstDay: number, endDay: number, freeDays: number, longestCycle: number | null = null): Rebuilt {
  const left = new Set(numbers.excluded);
  // for a woman who records her periods, only days inside a recorded cycle of at most the stated length are searched
  const inside = longestCycle === null ? null : insideCycles(numbers.period_starts, longestCycle, firstDay, endDay);
  const searched = numbers.logged.filter((day) => day >= firstDay && day < endDay && !left.has(day) && (inside === null || inside.has(day)));
  const kept = new Set(searched);
  return { searched, spells: numbers.things.map((found) => onsets(found, freeDays).filter((day) => kept.has(day))) };
}

/** The four numbers of a pattern, worked out from the spells and searched days alone. */
export function addUp(searched: readonly number[], first: readonly number[], second: readonly number[], from: number, to: number) {
  const kept = new Set(searched);
  const window = new Set(first.flatMap((day) => Array.from({ length: to - from + 1 }, (_, offset) => day + from + offset)).filter((day) => kept.has(day)));
  return { events: second.length, hits: second.filter((day) => window.has(day)).length, days: searched.length, windowDays: window.size };
}

/** Consecutive days as [first, last] pairs, so that years of days stay small. */
export function ranges(days: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const day of days) {
    const last = out[out.length - 1];
    if (last && day === last[1] + 1) last[1] = day;
    else out.push([day, day]);
  }
  return out;
}
