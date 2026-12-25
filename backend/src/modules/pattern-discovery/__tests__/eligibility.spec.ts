import { describe, expect, it } from 'vitest';

import { parseSearch, type DiscoverySpec } from '../discovery-contract.js';
import { modeFromRows } from '../discovery-finding.analysis.js';
import { searchModeNow, statedLongEnough, undatedPregnancy, usingNow } from '../eligibility.js';

/** M11.6 amendment 3: who is searched, and which way, driven with fakes. Every number is synthetic. */
const base = {
  schema: 'cxi-discovery/1', pairs: [['symptoms.night_sweats', 'symptoms.headache']], firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
  minLoggedShare: 0.5, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05,
};
const cycling = { smoothingWidth: 2, priorDays: 2, blockPriorEvents: 1, blockScaleLimit: 4, longestCycleDays: 45, reachDays: 20, minCompleteCycles: 6, daysAfterPregnancy: 90, hormonalMethods: ['COMBINED_PILL', 'HORMONAL_IUD'] };
const inputs = ['cycles', 'symptoms.night_sweats', 'symptoms.headache'];
const spec = (modes: string[]): DiscoverySpec => {
  const parameters = { ...base, modes, ...(modes.includes('PAST_MENOPAUSE') ? { minDaysSinceLastPeriod: 30 } : {}), ...(modes.includes('CYCLING') ? { cycling } : {}) };
  const parsed = parseSearch(inputs, parameters);
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
};
const TODAY = '2026-01-01';
const mine = { source: 'USER_ENTERED', verification: 'UNVERIFIED' };

function prisma(options: { stopped?: string | null; hormones?: boolean; methods?: object[]; later?: object[]; pregnancies?: object[] }) {
  return {
    periodsStoppedStatement: { findUnique: async () => (options.stopped ? { lastPeriodOn: new Date(options.stopped) } : null) },
    noHormonalMedicinesStatement: { count: async () => (options.hormones ? 1 : 0) },
    cycleRecord: { findMany: async () => options.later ?? [] },
    contraceptionPeriod: { findMany: async () => options.methods ?? [] },
    pregnancy: { findMany: async () => options.pregnancies ?? [] },
  } as never;
}
const mode = (modes: string[], options: Parameters<typeof prisma>[0]) => searchModeNow(prisma(options), 'owner', spec(modes), TODAY);

describe('which way she is searched', () => {
  it('a woman who states her periods stopped is searched past menopause, and only if that is allowed, long enough ago and with no period since', async () => {
    expect(await mode(['PAST_MENOPAUSE', 'CYCLING'], { stopped: '2024-01-01' })).toBe('PAST_MENOPAUSE');
    expect(await mode(['PAST_MENOPAUSE'], { stopped: '2025-12-20' })).toBeNull();
    expect(await mode(['PAST_MENOPAUSE'], { stopped: '2024-01-01', later: [mine] })).toBeNull();
    expect(await mode(['PAST_MENOPAUSE'], { stopped: '2024-01-01', later: [{ source: 'USER_ENTERED', verification: 'REJECTED' }] })).toBe('PAST_MENOPAUSE');
    expect(await mode(['PAST_MENOPAUSE'], { stopped: '2024-01-01', pregnancies: [{ startedOn: null }] })).toBeNull();
  });

  it('a woman who states her periods stopped is never searched as one who records them, whatever she also states', async () => {
    expect(await mode(['CYCLING'], { stopped: '2024-01-01', hormones: true })).toBeNull();
    expect(await mode(['CYCLING'], { stopped: '2025-12-20', hormones: true })).toBeNull();
  });

  it('a woman who does not is searched as one who records her periods only if the definition allows it and she states she uses no hormonal medicines', async () => {
    expect(await mode(['CYCLING'], { hormones: true })).toBe('CYCLING');
    expect(await mode(['PAST_MENOPAUSE', 'CYCLING'], { hormones: true })).toBe('CYCLING');
    expect(await mode(['PAST_MENOPAUSE'], { hormones: true })).toBeNull();
    expect(await mode(['CYCLING'], {})).toBeNull();
  });

  it('she is not searched while she uses a hormonal method, nor with a pregnancy whose start is unknown', async () => {
    const pill = { method: 'COMBINED_PILL', isCurrent: true, endedOn: null, ...mine };
    expect(await mode(['CYCLING'], { hormones: true, methods: [pill] })).toBeNull();
    expect(await mode(['CYCLING'], { hormones: true, methods: [{ ...pill, method: 'CONDOM' }] })).toBe('CYCLING');
    expect(await mode(['CYCLING'], { hormones: true, methods: [{ ...pill, isCurrent: false, endedOn: new Date('2025-06-01') }] })).toBe('CYCLING');
    expect(await mode(['CYCLING'], { hormones: true, methods: [{ ...pill, isCurrent: false, endedOn: new Date('2026-01-01') }] })).toBeNull();
    expect(await mode(['CYCLING'], { hormones: true, methods: [{ ...pill, verification: 'REJECTED' }] })).toBe('CYCLING');
    expect(await mode(['CYCLING'], { hormones: true, pregnancies: [{ startedOn: null }] })).toBeNull();
  });

  it('knows the plain rules', () => {
    expect([statedLongEnough({ minDaysSinceLastPeriod: 30 }, '2025-12-02', TODAY), statedLongEnough({ minDaysSinceLastPeriod: null }, '2020-01-01', TODAY), statedLongEnough({ minDaysSinceLastPeriod: 30 }, null, TODAY)]).toEqual([true, false, false]);
    expect([undatedPregnancy([]), undatedPregnancy([{ startedOn: null }])]).toEqual([false, true]);
    expect(usingNow([{ method: 'IMPLANT', isCurrent: true, endedOn: null }], ['COMBINED_PILL'], TODAY)).toBe(false);
  });
});

describe('which way she is searched, from the records a calculation was given', () => {
  const dataset = (contraception: object[] = [], cycles: string[] = []) =>
    ({
      quality: { domains: [] },
      spans: [
        ...cycles.map((day) => ({ domain: 'cycles', start: { precision: 'DAY', day }, end: null, flags: [], source: { table: 'CycleRecord', id: day } })),
        ...contraception,
      ],
    }) as never;
  const rows = (map: Record<string, object[]>) => new Map(Object.entries(map)) as never;
  const pill = { domain: 'contraception', category: 'COMBINED_PILL', start: { precision: 'DAY', day: '2025-11-01' }, end: null, flags: ['OPEN_ENDED'], source: { table: 'ContraceptionPeriod', id: 'c1' } };

  it('picks the mode the same way', () => {
    expect(modeFromRows(spec(['PAST_MENOPAUSE']), rows({ PeriodsStoppedStatement: [{ lastPeriodOn: '2024-01-01' }] }), dataset(), TODAY)).toEqual({ mode: 'PAST_MENOPAUSE', lastPeriodOn: '2024-01-01' });
    expect(modeFromRows(spec(['PAST_MENOPAUSE']), rows({ PeriodsStoppedStatement: [{ lastPeriodOn: '2024-01-01' }] }), dataset([], ['2025-02-01']), TODAY)).toBeNull();
    expect(modeFromRows(spec(['CYCLING']), rows({ PeriodsStoppedStatement: [{ lastPeriodOn: '2024-01-01' }], NoHormonalMedicinesStatement: [{ id: 'x' }] }), dataset(), TODAY)).toBeNull();
    expect(modeFromRows(spec(['CYCLING']), rows({ NoHormonalMedicinesStatement: [{ id: 'x' }] }), dataset(), TODAY)).toEqual({ mode: 'CYCLING', lastPeriodOn: null });
    expect(modeFromRows(spec(['CYCLING']), rows({}), dataset(), TODAY)).toBeNull();
    expect(modeFromRows(spec(['CYCLING']), rows({ NoHormonalMedicinesStatement: [{ id: 'x' }], Pregnancy: [{ startedOn: null }] }), dataset(), TODAY)).toBeNull();
  });

  it('does not search a woman who is using a hormonal method now', () => {
    const statement = rows({ NoHormonalMedicinesStatement: [{ id: 'x' }] });
    expect(modeFromRows(spec(['CYCLING']), statement, dataset([pill]), TODAY)).toBeNull();
    expect(modeFromRows(spec(['CYCLING']), statement, dataset([{ ...pill, category: 'CONDOM' }]), TODAY)).toEqual({ mode: 'CYCLING', lastPeriodOn: null });
  });
});
