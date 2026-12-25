/**
 * What becomes of a change to her experience, as plain arithmetic (M14.3 D2, D3). Pure: no database, no value of hers beyond the lists the
 * caller passes in and forgets. A preference value is never stored; only whole percentages and counts are.
 */
import type { EngagementKindName } from './preference-registry.js';

/** The kind of use that tells whether a key helped: using the thing it puts first. Keys not listed have no use to measure. */
export const USE_KIND_OF_KEY: Readonly<Record<string, EngagementKindName>> = {
  quickActions: 'QUICK_ACTION_USED',
  'dashboard.layout': 'FEATURE_OPENED',
  'input.preferred': 'INPUT_METHOD_USED',
};

/** How many items of a value count as "placed first". */
const PLACED: Readonly<Record<string, number>> = { quickActions: 6, 'dashboard.layout': 3, 'input.preferred': 1 };

/** The items a value puts first, or null when the key has none or the value is not set. */
export function placedOf(key: string, value: unknown): string[] | null {
  const size = PLACED[key];
  if (!size || value === null || value === undefined) return null;
  const items = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : typeof value === 'string' ? [value] : [];
  return items.length === 0 ? null : items.slice(0, size);
}

/** The whole percentage of uses that fell on the placed items, or null when nothing was used or nothing was placed. */
export function placedSharePct(rows: ReadonlyArray<{ key: string; count: number }>, placed: readonly string[] | null): number | null {
  if (!placed) return null;
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total <= 0) return null;
  const inside = rows.filter((row) => placed.includes(row.key)).reduce((sum, row) => sum + row.count, 0);
  return Math.round((inside / total) * 100);
}

export const OUTCOME_WINDOW_DAYS = 14;
export const KEPT_DAYS = 30;
export const REVERT_QUICK_DAYS = 7;

/** The day number of a date-only value, for whole-day arithmetic that no time zone can shift. */
export const dayNumber = (day: Date): number => Math.floor(day.getTime() / 86_400_000);

export const HOW_OF_KIND: Readonly<Record<string, string>> = {
  SET: 'SET_BY_HER',
  CLEARED: 'CLEARED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  RESET: 'RESET',
  REVERTED: 'REVERTED',
  AUTO_APPLIED: 'AUTO_APPLIED',
};
