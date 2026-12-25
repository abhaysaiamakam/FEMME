import { describe, expect, it } from 'vitest';

import { compareWithUsual, type DayValue } from '../behaviour-baseline.js';
import { SIGNALS } from '../behaviour-signals.js';

const TODAY = '2026-12-23';
const day = (back: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
/** `before` for the four weeks, `recent` for the last seven completed days. */
const series = (before: (i: number) => number, recent: number): DayValue[] => [
  ...Array.from({ length: 28 }, (_, i) => ({ day: day(8 + i), value: before(i) })),
  ...Array.from({ length: 7 }, (_, i) => ({ day: day(1 + i), value: recent })),
];

describe('her own usual (M17.2)', () => {
  it('says higher or lower only past her spread, a quarter of her usual and the floor', () => {
    expect(compareWithUsual(series(() => 40, 95), TODAY, 30)).toMatchObject({ state: 'HIGHER', usual: 40, recent: 95 });
    expect(compareWithUsual(series(() => 200, 120), TODAY, 30).state).toBe('LOWER');
    expect(compareWithUsual(series(() => 200, 240), TODAY, 30).state).toBe('USUAL'); // past the floor, not a quarter
    expect(compareWithUsual(series((i) => (i % 2 ? 0 : 200), 180), TODAY, 30).state).toBe('USUAL'); // her days vary that much
  });
  it('says nothing from too little, and never counts today or a missing day', () => {
    expect(compareWithUsual(series(() => 40, 95).slice(20), TODAY, 30).state).toBe('NOT_ENOUGH_DATA');
    expect(compareWithUsual([], TODAY, 30)).toEqual({ state: 'NOT_ENOUGH_DATA', baselineDays: 0, recentDays: 0 });
    expect(compareWithUsual([...series(() => 40, 40), { day: TODAY, value: 1400 }], TODAY, 30).state).toBe('USUAL');
  });
  it('never asks about charging, battery or how she uses FEMME, and offers iPhone nothing it cannot give', () => {
    for (const key of ['CHARGING_SESSIONS', 'CHARGING_MINUTES', 'BATTERY_USED_PERCENT', 'FEMME_USES', 'NOTIFICATIONS_OPENED'] as const) expect(SIGNALS[key].asks, key).toBe(false);
    for (const key of ['SCREEN_MINUTES', 'NIGHT_MINUTES', 'PICKUPS', 'APP_CATEGORY_MINUTES'] as const) expect(SIGNALS[key].platforms, key).not.toContain('IOS');
  });
});
