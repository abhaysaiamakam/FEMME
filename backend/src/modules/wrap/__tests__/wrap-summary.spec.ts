import { describe, expect, it } from 'vitest';

import { buildWrap, eased, PLANTS, stageFor, type PlantKey, type WrapInput } from '../wrap-summary.js';

const day = (month: number, d: number) => `2026-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const every = (months: number[], count: number) => months.flatMap((m) => Array.from({ length: count }, (_, i) => day(m, i + 1)));
const YEAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const input = (over: Partial<WrapInput> = {}, days: Partial<Record<PlantKey, string[]>> = {}): WrapInput => ({
  year: 2026,
  days: Object.fromEntries(PLANTS.map((p) => [p.key, days[p.key] ?? []])) as unknown as Record<PlantKey, string[]>,
  usedBefore: [], symptoms: [], conditions: [], labTests: [], periodStarts: [], patterns: [], ...over,
});
const headaches = [...every([1, 2, 3], 3), ...every([7, 8], 1)].map((d) => ({ name: 'Headache', day: d }));

describe('her year with FEMME', () => {
  it('grows the garden by months done, not by entries, and leaves out what she never did', () => {
    expect([stageFor(0), stageFor(3), stageFor(4), stageFor(9)]).toEqual([null, 'SEED', 'SPROUT', 'BLOOM']);
    const wrap = buildWrap(input({}, { NIGHT_FLOWERS: every(YEAR, 1), POND: every([1], 28) }));
    expect(wrap.garden.map((g) => [g.plant, g.stage])).toEqual([['NIGHT_FLOWERS', 'BLOOM'], ['POND', 'SEED']]);
  });

  it('says something eased only when she kept logging in both halves of the year', () => {
    expect(eased(headaches, new Set(every(YEAR, 10)))).toEqual([{ name: 'Headache', first: 9, second: 2 }]);
    expect(eased(headaches, new Set(every([1, 2, 3, 4, 5, 6, 7], 10)))).toEqual([]);
    expect(eased(headaches.slice(-2), new Set(every(YEAR, 10)))).toEqual([]);
  });

  it('gives a short wrap, with nothing filled in, when there is little to go on', () => {
    const wrap = buildWrap(input({ symptoms: headaches, patterns: [{ of: 'headaches' }] }, { HERBS: every([1], 3) }));
    expect(wrap.short).toBe(true);
    expect(wrap.cards.map((c) => c.key)).toEqual(['SHOWING_UP', 'NEXT_YEAR']);
    expect(buildWrap(input()).cards.map((c) => c.key)).toEqual(['NEXT_YEAR']);
  });

  it('keeps sensitive events out, and shares no health detail', () => {
    const wrap = buildWrap(input({
      symptoms: headaches,
      conditions: [{ name: 'Miscarriage', addedThisYear: true, resolvedThisYear: false }, { name: 'Anaemia', addedThisYear: false, resolvedThisYear: true }],
      patterns: [{ of: 'migraine episodes' }, { of: 'headaches' }, { of: 'headaches' }],
    }, { HERBS: every(YEAR, 10) }));
    const text = JSON.stringify(wrap.cards);
    expect(text).not.toMatch(/miscarriage/i);
    expect(text).toContain('You marked Anaemia as resolved.');
    expect(text).toContain('not a cause');
    expect(text).not.toContain('migraine');
    expect(text.match(/often came/g)).toHaveLength(1);
    expect(JSON.stringify(wrap.share)).not.toMatch(/headache|anaemia|2026-/i);
  });
});
