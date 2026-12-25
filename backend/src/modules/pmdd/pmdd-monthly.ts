import { NOT_SAID, PMDD_ITEMS, type PmddItem } from './pmdd-day-view.js';

export const PMDD_MONTHLY_VERSION = 'pmdd-monthly@1';
const LEVELS = ['NONE', 'A_LITTLE', 'QUITE_A_LOT', 'SEVERE', NOT_SAID] as const;
type Level = (typeof LEVELS)[number];

export const PMDD_MONTHLY_LIMITATIONS = ['ONLY_WHAT_SHE_RECORDED', 'A_DAY_WITHOUT_AN_ENTRY_IS_NOT_COUNTED_AS_NONE', 'NO_COMPARISON_AND_NO_CAUSE', 'NOT_A_CLINICAL_MEASURE'] as const;

export type PmddDayRow = { day: Date } & Record<PmddItem, string | null>;

export interface PmddMonth {
  month: string;
  daysRecorded: number;
  items: Record<PmddItem, Record<Level, number>>;
}

/**
 * Month by month, how many days she recorded at each level, one item at a time (M10.8, R4). Nothing is added across
 * items, averaged, compared or named. Worked out on request and never stored, so a correction or deletion leaves no old
 * count behind (E6).
 */
export function summarisePmddMonths(rows: readonly PmddDayRow[]): PmddMonth[] {
  const months = new Map<string, PmddMonth>();
  for (const row of rows) {
    const key = row.day.toISOString().slice(0, 7);
    let month = months.get(key);
    if (!month) {
      const empty = () => Object.fromEntries(LEVELS.map((level) => [level, 0])) as Record<Level, number>;
      month = { month: key, daysRecorded: 0, items: Object.fromEntries(PMDD_ITEMS.map((item) => [item, empty()])) as PmddMonth['items'] };
      months.set(key, month);
    }
    month.daysRecorded += 1;
    for (const item of PMDD_ITEMS) month.items[item][(row[item] ?? NOT_SAID) as Level] += 1;
  }
  return [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}
