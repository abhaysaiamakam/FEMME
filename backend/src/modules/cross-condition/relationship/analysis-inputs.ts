import type { CxiDataset, Observation } from '../dataset.types.js';
import { dayInterval } from '../time-alignment.js';
import type { Analysis, ExposureWindow, Per } from './analysis-contract.js';
import { context, eventsOf, phase, position, type Context, type DayWindow } from './features.js';
import type { RelationshipSpec } from './relationship-contract.js';

/**
 * The numbers one declared analysis needs (M11.3 stage C). Pure. Only counts, days and values leave this function: no
 * name, word, identifier or date (plan D2).
 *
 * - **Periods are whole ones only** inside the window and up to the evaluation date: a part of a cycle or month would be a
 *   smaller denominator presented as a whole one.
 * - A **run of event days counts once**, by its first day, in the **window test and the before-and-after comparison**
 *   (owner D11), where the relationship says how many free days end a run. Plain counts (per period, over time, two series
 *   together) count **days with an event**, however many entries a day has: a daily medicine is not one event. Each result
 *   says which it counted.
 * - A month or year date has no day and is not counted.
 * - A cycle that overlaps a recorded pregnancy is not a cycle: it is left out of every per-cycle count and of the window
 *   test, and counted as left out. (A missed period record cannot be told from a long cycle and stays.)
 */
export type WireTest =
  | { kind: 'exposure'; days_with_event_in: number; days_with_event: number; days_in: number; days: number; alpha: number; min_events: number }
  | { kind: 'frequency'; counts: number[] }
  | { kind: 'series'; values: number[] }
  | { kind: 'pair'; first: number[]; second: number[]; min_pairs: number }
  | { kind: 'baseline'; history: number[]; recent: number[]; spread_multiple: number; min_spread: number; min_history: number; min_recent: number };

export interface Prepared {
  /** null when there is nothing to send: no whole period, or no value. */
  test: WireTest | null;
  /** Whole periods (cycles or months) used, or for a value series the number of values. */
  periods: number;
  /** Cycles left out of a window analysis: a recorded pregnancy, or a period end needed and not recorded. */
  excludedCycles: number;
  /** What was counted: runs of event days, days with an event, or recorded values. */
  unit: 'EPISODES' | 'DAYS' | 'VALUES';
}

const DAY_MS = 86_400_000;
const num = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const text = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const LIMIT = 1_200;

interface Range {
  first: number;
  last: number;
}

/** The first day of each run of event days (or each event day), oldest first, over her whole history. */
export function eventStarts(days: readonly string[], freeDays: number | null): number[] {
  const unique = [...new Set(days.map(num))].sort((a, b) => a - b);
  if (freeDays === null) return unique;
  return unique.filter((day, i) => i === 0 || day - unique[i - 1] - 1 >= freeDays);
}

/**
 * Which days of one whole cycle fall in the window, first day first; null when the days cannot all be told apart, which
 * would bias the share, so the cycle is left out whole.
 */
export function insideDays(shape: ExposureWindow, of: string, cycle: { first: number; last: number }, ctx: Context): boolean[] | null {
  const inside: boolean[] = [];
  for (let day = cycle.first; day <= cycle.last; day += 1) {
    if ('phase' in shape) {
      const item = position({ id: '', day: text(day), first: text(day), last: text(day), month: null, flags: [] }, ctx);
      const found = phase(item, { type: 'cycle-phase', of, lutealDays: shape.lutealDays, periovulatoryDays: shape.periovulatoryDays }, ctx);
      if (found.phase === null) return null;
      inside.push(found.phase === shape.phase);
    } else {
      inside.push(ctx.starts.some((item) => day - num(item.start) >= -shape.daysBefore && day - num(item.start) <= shape.daysAfter));
    }
  }
  return inside;
}

/** Whole cycles (start to the day before the next) or whole months inside the window and not after the evaluation date. */
export function wholePeriods(per: Per, starts: readonly string[], window: DayWindow, evaluationDate: string): Range[] {
  const from = num(window.from);
  const to = Math.min(num(window.to), num(evaluationDate));
  const out: Range[] = [];
  if (per === 'cycle') {
    for (let i = 0; i + 1 < starts.length; i += 1) out.push({ first: num(starts[i]), last: num(starts[i + 1]) - 1 });
  } else {
    let [year, month] = window.from.slice(0, 7).split('-').map(Number);
    for (;;) {
      const range = dayInterval({ precision: 'MONTH', month: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}` });
      if (num(range.first) > to) break;
      out.push({ first: num(range.first), last: num(range.last) });
      [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
    }
  }
  return out.filter((range) => range.first >= from && range.last <= to);
}

export function prepare(analysis: Analysis, spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): Prepared {
  const ctx = context(dataset, window, evaluationDate);
  const starts = ctx.starts.map((item) => item.start);
  const input = (name: string) => spec.inputs.find((item) => item.name === name)!;
  const daysOf = (name: string) => eventsOf(input(name), dataset).flatMap((event) => (event.day !== null && event.day <= evaluationDate ? [event.day] : []));
  const episodes = (analysis.type === 'exposure' || analysis.type === 'baseline') && spec.episodeFreeDays !== null;
  const unit: Prepared['unit'] = 'measure' in analysis && analysis.measure === 'value' ? 'VALUES' : episodes ? 'EPISODES' : 'DAYS';
  const startsOf = (name: string) => eventStarts(daysOf(name), episodes ? spec.episodeFreeDays : null);
  const counts = (name: string, periods: readonly Range[]): number[] => {
    const events = startsOf(name);
    return periods.map((period) => events.filter((day) => day >= period.first && day <= period.last).length);
  };
  const nothing = (periods: number, excludedCycles = 0): Prepared => ({ test: null, periods, excludedCycles, unit });
  const withoutPregnancy = (ranges: readonly Range[]) => {
    const kept = ranges.filter((range) => !ctx.pregnancies.some((item) => num(item.first) <= range.last && num(item.last) >= range.first));
    return { kept, excluded: ranges.length - kept.length };
  };

  // counts only, made by the gates (M11.5): nothing is sent for it
  if (analysis.type === 'recurrence' || analysis.type === 'cycle-lengths' || analysis.type === 'before-after') return nothing(0);

  if (analysis.type === 'exposure') {
    const { kept: cycles, excluded: pregnancyCycles } = withoutPregnancy(wholePeriods('cycle', starts, window, evaluationDate));
    const events = new Set(startsOf(analysis.of));
    const shape = analysis.window;
    let days = 0;
    let daysIn = 0;
    let withEvent = 0;
    let withEventIn = 0;
    let excluded = pregnancyCycles;
    let used = 0;
    for (const cycle of cycles) {
      const inside = insideDays(shape, analysis.of, cycle, ctx);
      if (inside === null) {
        excluded += 1;
        continue;
      }
      used += 1;
      inside.forEach((isInside, offset) => {
        days += 1;
        daysIn += isInside ? 1 : 0;
        if (events.has(cycle.first + offset)) {
          withEvent += 1;
          withEventIn += isInside ? 1 : 0;
        }
      });
    }
    if (days === 0) return nothing(0, excluded);
    return {
      test: { kind: 'exposure', days_with_event_in: withEventIn, days_with_event: withEvent, days_in: daysIn, days, alpha: analysis.alpha, min_events: analysis.minEvents },
      periods: used, excludedCycles: excluded, unit,
    };
  }

  const all = wholePeriods(analysis.per, starts, window, evaluationDate);
  const { kept: periods, excluded: skipped } = analysis.per === 'cycle' ? withoutPregnancy(all) : { kept: all, excluded: 0 };
  if (analysis.type === 'together') {
    if (periods.length === 0 || periods.length > LIMIT) return nothing(periods.length, skipped);
    return { test: { kind: 'pair', first: counts(analysis.first, periods), second: counts(analysis.second, periods), min_pairs: analysis.minPairs }, periods: periods.length, excludedCycles: skipped, unit };
  }
  if (analysis.type === 'frequency') {
    if (periods.length === 0 || periods.length > LIMIT) return nothing(periods.length, skipped);
    return { test: { kind: 'frequency', counts: counts(analysis.of, periods) }, periods: periods.length, excludedCycles: skipped, unit };
  }

  const values = analysis.measure === 'count' ? (periods.length > LIMIT ? [] : counts(analysis.of, periods)) : measured(input(analysis.of).name, spec, dataset, window, evaluationDate);
  if (values.length === 0 || values.length > LIMIT) return nothing(values.length, skipped);
  if (analysis.type === 'over-time') return { test: { kind: 'series', values }, periods: values.length, excludedCycles: skipped, unit };
  if (values.length <= analysis.recentPeriods) return nothing(values.length, skipped);
  return {
    test: {
      kind: 'baseline', history: values.slice(0, -analysis.recentPeriods), recent: values.slice(-analysis.recentPeriods),
      spread_multiple: analysis.spreadMultiple, min_spread: analysis.minSpread, min_history: analysis.minHistory, min_recent: analysis.minRecent,
    },
    periods: values.length, excludedCycles: skipped, unit,
  };
}

/** A measurement's or laboratory result's canonical values in time order, in one unit only: the unit of the latest. */
function measured(name: string, spec: RelationshipSpec, dataset: CxiDataset, window: DayWindow, evaluationDate: string): number[] {
  const wanted = new Set(eventsOf(spec.inputs.find((item) => item.name === name)!, dataset)
    .flatMap((event) => (event.day !== null && event.day >= window.from && event.day <= window.to && event.day <= evaluationDate ? [event.id] : [])));
  const records = dataset.observations.filter((record): record is Observation => wanted.has(record.source.id) && record.quantity?.canonical != null);
  const unit = records.at(-1)?.quantity!.canonical!.unit;
  return records.filter((record) => record.quantity!.canonical!.unit === unit).map((record) => Number(record.quantity!.canonical!.value));
}
