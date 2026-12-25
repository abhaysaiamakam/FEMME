import { describe, expect, it } from 'vitest';

import { pmddDiary } from '../demo-pmdd.js';

describe('the demonstration PMDD diary', () => {
  const starts = ['2026-08-01', '2026-08-29', '2026-09-26', '2026-10-24', '2026-11-21', '2026-12-19'], diary = pmddDiary(starts, '2026-12-24');

  it('is the same every time, one entry a day, inside her own cycles and never after the last day', () => {
    expect(pmddDiary(starts, '2026-12-24')).toEqual(diary);
    expect(new Set(diary.map((d) => d.day)).size).toBe(diary.length);
    expect(diary[0]!.day >= '2026-08-29').toBe(true);
    expect(diary.at(-1)!.day <= '2026-12-24').toBe(true);
  });
  it('leaves days without an entry, and answers without a word, as a real diary does', () => {
    expect(diary.length).toBeLessThan(110);
    expect(diary.length).toBeGreaterThan(70);
    expect(diary.some((d) => d.lowMood === undefined)).toBe(true);
    expect(diary.some((d) => d.irritability === 'SEVERE')).toBe(true);
  });
  it('writes nothing for a woman without periods', () => expect(pmddDiary([], '2026-12-24')).toEqual([]));
});
