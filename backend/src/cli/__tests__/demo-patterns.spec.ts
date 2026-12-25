import { describe, expect, it } from 'vitest';

import { phoneDay, sweatDays } from '../demo-patterns.js';

describe('demonstration patterns', () => {
  const heads = ['2026-01-05', '2026-01-20', '2026-01-21', '2026-02-10', '2026-03-01', '2026-03-20', '2026-04-02'];
  it('places night sweats near most headaches, never twice on a day and never after the last day', () => {
    const days = sweatDays(heads, '2026-03-25');
    expect(new Set(days).size).toBe(days.length);
    expect(days).toContain('2026-01-04');
    expect(days.every((day) => day <= '2026-03-25')).toBe(true);
    expect(sweatDays([], '2026-03-25')).toEqual([]);
  });
  it('gives the same day the same numbers, and more at night on a late day', () => {
    const night = (late: boolean) => phoneDay('2026-12-20', late).find((d) => d.signal === 'NIGHT_MINUTES')!.value;
    expect(phoneDay('2026-12-20', true)).toEqual(phoneDay('2026-12-20', true));
    expect(night(true)).toBeGreaterThan(night(false) + 20);
    expect(phoneDay('2026-12-20', false).every((d) => Number.isInteger(d.value) && d.value >= 0)).toBe(true);
  });
});
