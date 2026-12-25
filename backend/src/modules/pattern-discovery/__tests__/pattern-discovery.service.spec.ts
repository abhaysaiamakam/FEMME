import { describe, expect, it, vi } from 'vitest';

import { PatternDiscoveryService, periodSince, statedLongEnough, undatedPregnancy } from '../pattern-discovery.service.js';

/**
 * M11.6 stage B: an owner's own records are refused only as a whole in practice, so the check on each record type is
 * driven here with fakes. Every number is synthetic.
 */
const rule = {
  id: 'v1', effectiveFrom: null, evidenceRetired: false, requiredInputs: ['cycles', 'symptoms.night_sweats', 'symptoms.headache'],
  parameters: {
    schema: 'cxi-discovery/1', pairs: [['symptoms.night_sweats', 'symptoms.headache']], firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
    minLoggedShare: 0.5, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05, minDaysSinceLastPeriod: 30, modes: ['PAST_MENOPAUSE'],
  },
};

const dataset = (refused?: string) => ({
  quality: { domains: ['cycles', 'pregnancy', 'symptoms'].map((domain) => ({ domain, status: domain === refused ? 'DENIED' : 'READ' })) },
  spans: [],
  observations: [],
});

function service(options: { permitted?: boolean; lastPeriodOn?: string | null; refused?: string; later?: object[]; pregnancies?: object[] }) {
  const build = vi.fn(async () => ({ status: 'OK', dataset: dataset(options.refused) }));
  const statement = vi.fn(async () => (options.lastPeriodOn === null ? null : { lastPeriodOn: new Date(options.lastPeriodOn ?? '2024-01-01') }));
  const postJson = vi.fn();
  const made = new PatternDiscoveryService(
    {
      periodsStoppedStatement: { findUnique: statement },
      noHormonalMedicinesStatement: { count: async () => 0 },
      cycleRecord: { findMany: async () => options.later ?? [] },
      contraceptionPeriod: { findMany: async () => [] },
      pregnancy: { findMany: async () => options.pregnancies ?? [] },
    } as never,
    { approvedMethod: async () => rule } as never,
    { permitted: async () => (options.permitted === false ? null : { domains: [], reports: [] }), build } as never,
    { postJson } as never,
  );
  return { search: () => made.search('owner', '2026-01-01'), build, statement, postJson };
}

describe('pattern discovery service', () => {
  it('reads nothing further without her consent', async () => {
    const off = service({ permitted: false });
    expect(await off.search()).toEqual({ status: 'NOT_PERMITTED' });
    expect([off.statement.mock.calls.length, off.build.mock.calls.length]).toEqual([0, 0]);
  });

  it('reads no record of hers but her statements unless she is to be searched', async () => {
    for (const lastPeriodOn of [null, '2025-12-10']) {
      const early = service({ lastPeriodOn });
      expect(await early.search(), String(lastPeriodOn)).toEqual({ status: 'NOT_ELIGIBLE' });
      expect([early.build.mock.calls.length, early.postJson.mock.calls.length]).toEqual([0, 0]);
    }
  });

  it.each(['cycles', 'pregnancy', 'symptoms'])('refuses when %s may not be read, and sends nothing', async (refused) => {
    const one = service({ refused });
    expect(await one.search()).toEqual({ status: 'NOT_PERMITTED' });
    expect(one.postJson).not.toHaveBeenCalled();
  });

  it('sends nothing when a period is recorded after her date, or a pregnancy has no start date', async () => {
    for (const options of [{ later: [{ source: 'USER_ENTERED', verification: 'UNVERIFIED' }] }, { pregnancies: [{ startedOn: null }] }]) {
      const one = service(options);
      expect(await one.search()).toEqual({ status: 'NOT_ELIGIBLE' });
      expect(one.postJson).not.toHaveBeenCalled();
    }
  });

  it('counts the days since the date she states, and takes a dated pregnancy', () => {
    const spec = { minDaysSinceLastPeriod: 30 };
    expect([statedLongEnough(spec, '2025-12-02', '2026-01-01'), statedLongEnough(spec, '2025-12-03', '2026-01-01'), statedLongEnough(spec, null, '2026-01-01')]).toEqual([true, false, false]);
    expect([undatedPregnancy([{ startedOn: new Date() }]), undatedPregnancy([]), undatedPregnancy([{ startedOn: '2024-01-01' }, { startedOn: null }])]).toEqual([false, false, true]);
    expect(periodSince(dataset() as never, '2024-01-01')).toBe(false);
  });
});
