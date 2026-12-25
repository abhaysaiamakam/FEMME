import { describe, expect, it } from 'vitest';
import { fertilitySignsFor, generateLife, seeded } from '../demo-data/life-generator.js';

describe('the demonstration fertility signs', () => {
  const cycles = ['2026-07-01', '2026-07-30', '2026-08-28', '2026-09-26', '2026-10-25'].map((periodStart) => ({ periodStart, periodEnd: periodStart, bleedingIntensity: 'MEDIUM' as const }));

  it('covers the last three finished cycles and the running one, and nothing after the last day', () => {
    const signs = fertilitySignsFor(cycles, '2026-11-10', seeded(1));
    const days = signs.map((item) => item.day).sort();
    expect(days[0] >= '2026-07-30').toBe(true);
    expect(days.at(-1)! <= '2026-11-10').toBe(true);
    // a 29-day cycle from 28 August: the positive tests come just before its middle
    expect(signs.filter((item) => item.type === 'OVULATION_TEST' && item.valueCode === 'POSITIVE' && item.day >= '2026-08-28' && item.day < '2026-09-26').map((item) => item.day)).toEqual(['2026-09-10', '2026-09-11']);
    expect(new Set(signs.map((item) => `${item.day}${item.type}`)).size).toBe(signs.length);
  });

  it('is the same every time, and makes nothing up without a full cycle', () => {
    expect(generateLife('asha', '2026-12-15').observations).toEqual(generateLife('asha', '2026-12-15').observations);
    expect(generateLife('asha', '2026-12-15').observations.length).toBeGreaterThan(100);
    expect(fertilitySignsFor(cycles.slice(0, 1), '2026-07-10', seeded(1))).toEqual([]);
  });
});
