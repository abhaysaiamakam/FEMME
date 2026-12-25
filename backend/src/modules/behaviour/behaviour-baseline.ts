/**
 * Her own usual, and what differs from it (M17.2, BEH-041, BEH-042). Deterministic and only against herself: no population, no score.
 * The numbers are a demonstration choice, not reviewed by a clinician.
 */
export const BASELINE_DAYS = 28;
export const RECENT_DAYS = 7;
export const MIN_BASELINE_DAYS = 14;
export const MIN_RECENT_DAYS = 5;
const SPREAD_MULTIPLE = 2;
const MIN_SHARE = 0.25;

export interface DayValue {
  day: string;
  value: number;
}

export type BaselineResult =
  | { state: 'NOT_ENOUGH_DATA'; baselineDays: number; recentDays: number }
  | { state: 'USUAL' | 'HIGHER' | 'LOWER'; usual: number; recent: number; baselineDays: number; recentDays: number; from: string; to: string };

const DAY_MS = 86_400_000;
const shift = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + by * DAY_MS).toISOString().slice(0, 10);

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The last seven days against the four weeks before them, ending the day **before** `today`, which is not over. A day with nothing is missing,
 * never zero. A change must pass her own day-to-day spread, a quarter of her usual, and the signal's own floor: all three.
 */
export function compareWithUsual(values: readonly DayValue[], today: string, floor: number): BaselineResult {
  const to = shift(today, -1);
  const from = shift(to, -(RECENT_DAYS - 1));
  const earliest = shift(from, -BASELINE_DAYS);
  const recent = values.filter((item) => item.day >= from && item.day <= to).map((item) => item.value);
  const before = values.filter((item) => item.day >= earliest && item.day < from).map((item) => item.value);
  if (before.length < MIN_BASELINE_DAYS || recent.length < MIN_RECENT_DAYS) return { state: 'NOT_ENOUGH_DATA', baselineDays: before.length, recentDays: recent.length };
  const usual = median(before);
  const now = median(recent);
  const spread = median(before.map((value) => Math.abs(value - usual)));
  const needed = Math.max(SPREAD_MULTIPLE * spread, MIN_SHARE * usual, floor);
  const difference = now - usual;
  const state = difference >= needed ? 'HIGHER' : -difference >= needed ? 'LOWER' : 'USUAL';
  return { state, usual: Math.round(usual), recent: Math.round(now), baselineDays: before.length, recentDays: recent.length, from, to };
}
