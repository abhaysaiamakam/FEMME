import { describe, expect, it } from 'vitest';

import { isoWeek, threeMonthsAfter } from '../governance-reports.service.js';

const day = (value: string) => new Date(`${value}T12:00:00Z`);
const after = (value: string) => threeMonthsAfter(day(value)).toISOString().slice(0, 10);

describe('governance review dates (M3.2 D12, D13)', () => {
  it('adds three months as the database does, clamping to the end of a shorter month', () => {
    expect(after('2026-01-10')).toBe('2026-04-10');
    expect(after('2025-11-30')).toBe('2026-02-28');
    expect(after('2027-11-30')).toBe('2028-02-29');
    expect(after('2026-10-31')).toBe('2027-01-31');
    expect(after('2026-01-31')).toBe('2026-04-30');
  });

  it('names ISO weeks, also across the turn of a year', () => {
    expect(isoWeek(day('2026-12-08'))).toBe('2026-W50');
    expect(isoWeek(day('2026-12-13'))).toBe('2026-W50');
    expect(isoWeek(day('2026-12-14'))).toBe('2026-W51');
    expect(isoWeek(day('2027-01-01'))).toBe('2026-W53');
    expect(isoWeek(day('2027-01-04'))).toBe('2027-W01');
    expect(isoWeek(day('2024-12-30'))).toBe('2025-W01');
  });
});
