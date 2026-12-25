import { describe, expect, it, vi } from 'vitest';

import { createDiscoveryFindingAnalysis } from '../discovery-finding.analysis.js';

/** M11.6 stage C: what must hold before anything of hers is planned for reading, driven with fakes. */
const spec = { inputs: [{ name: 'symptoms.headache', domain: 'symptoms', code: 'HEADACHE' }], pairs: [], numbers: {}, modes: ['PAST_MENOPAUSE'], minDaysSinceLastPeriod: 30, cycling: null };
const ready = { status: 'READY', rule: { id: 'v1', key: 'pattern-discovery', version: 1 }, spec };
const reports = (refused?: string) => ['cycles', 'pregnancy', 'symptoms'].map((domain) => ({ domain, status: domain === refused ? 'DENIED' : 'READ' }));

function planned(options: { on?: number; definition?: unknown; access?: unknown; lastPeriodOn?: string | null }) {
  const permitted = vi.fn(async () => ('access' in options ? options.access : { domains: [], reports: reports() }));
  const definition = vi.fn(async () => options.definition ?? ready);
  const analysis = createDiscoveryFindingAnalysis(
    {
      patternSearchSetting: { count: async () => options.on ?? 1 },
      periodsStoppedStatement: { findUnique: async () => (('lastPeriodOn' in options ? options.lastPeriodOn : '2024-01-01') ? { lastPeriodOn: new Date(('lastPeriodOn' in options ? options.lastPeriodOn : '2024-01-01') as string) } : null) },
      noHormonalMedicinesStatement: { count: async () => 0 },
      cycleRecord: { findMany: async () => [] },
      contraceptionPeriod: { findMany: async () => [] },
      pregnancy: { findMany: async () => [] },
    } as never,
    { permitted } as never,
    { definition } as never,
  );
  return { plan: analysis.plan!('owner', { findingType: 'discovery', subjectKey: '' }, '2026-01-01'), permitted, definition };
}

describe('discovery finding gates', () => {
  it('plans a read only with her opt-in, an approved search and her permission', async () => {
    expect(await planned({}).plan).toMatchObject({ rules: [{ key: 'pattern-discovery', version: 1 }] });
  });

  it('does not so much as look at her permissions without her opt-in', async () => {
    const off = planned({ on: 0 });
    expect(await off.plan).toBeNull();
    expect(off.definition).not.toHaveBeenCalled();
    expect(off.permitted).not.toHaveBeenCalled();
  });

  it('plans nothing for a woman who has not stated her periods stopped, or did so too recently', async () => {
    expect(await planned({ lastPeriodOn: null }).plan).toBeNull();
    expect(await planned({ lastPeriodOn: '2025-12-20' }).plan).toBeNull();
  });

  it('plans nothing without an approved search, without consent or with a needed record type refused', async () => {
    expect(await planned({ definition: { status: 'NO_APPROVED_SEARCH' } }).plan).toBeNull();
    expect(await planned({ access: null }).plan).toBeNull();
    for (const refused of ['cycles', 'pregnancy', 'symptoms']) expect(await planned({ access: { domains: [], reports: reports(refused) } }).plan, refused).toBeNull();
  });
});
