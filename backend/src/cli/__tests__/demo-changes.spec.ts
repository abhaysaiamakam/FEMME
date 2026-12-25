import { describe, expect, it } from 'vitest';

import { bleedingDiary, LAKSHMI_FLUSHES } from '../demo-changes.js';

describe('The bleeding diary and hot flushes (demonstration data)', () => {
  const periods = [['2026-06-15', '2026-06-20'], ['2026-07-12', '2026-07-14'], ['2026-08-10', '2026-08-15'], ['2026-09-06', '2026-09-11'], ['2026-10-04', '2026-10-06'], ['2026-11-02', '2026-11-04'], ['2026-11-30', '2026-12-03']].map(([start, end]) => ({ start: start!, end: end! }));

  it('writes one line a day, in her own periods but for the spotting, and never after the last day', () => {
    const diary = bleedingDiary(periods, '2026-12-02'), days = diary.map((d) => d.day);
    expect(new Set(days).size).toBe(days.length);
    expect(days.every((d) => d <= '2026-12-02')).toBe(true);
    const outside = diary.filter((d) => !periods.some((p) => d.day >= p.start && d.day <= p.end));
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((d) => d.intensity === 'SPOTTING')).toBe(true);
  });

  it('leaves one day without an answer, and nothing without periods', () => {
    const days = new Set(bleedingDiary(periods, '2026-12-24').map((d) => d.day));
    expect(days.has('2026-10-06')).toBe(false);
    expect(days.has('2026-10-05')).toBe(true);
    expect(bleedingDiary([], '2026-12-24')).toEqual([]);
  });

  it('gives every hot flush a real time', () => {
    for (const [back, time] of LAKSHMI_FLUSHES) { expect(back).toBeGreaterThanOrEqual(0); expect(time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/); }
  });
});
