import { describe, expect, it, vi } from 'vitest';

import { UNIT_REGISTRY_VERSION } from '../../units/unit-registry.js';
import { CrossConditionDataLayer, validWindow } from '../cross-condition-data-layer.service.js';
import { LIFESTYLE_SCOPES, READABLE_DOMAINS, READABLE_SCOPES, UNAVAILABLE_DOMAINS } from '../domain-registry.js';
import { datasetProblems } from '../dataset-validation.js';
import type { CxiDataset } from '../dataset.types.js';

const WINDOW = { from: '2026-01-01', to: '2026-06-30' };
const TODAY = '2026-07-01';
const OWNER = 'owner-1';

type Decision = { authorized: true; reason: 'RESOURCE_OWNER' } | { authorized: false; reason: string };

function build(options: { decide?: (scopes: string[], purpose?: string) => Decision; rows?: Record<string, Array<Record<string, unknown>>> } = {}) {
  const authorize = vi.fn(async (_tx: unknown, request: { requiredScopes: string[]; purpose: string }) => (options.decide ?? (() => ({ authorized: true, reason: 'RESOURCE_OWNER' })))(request.requiredScopes, request.purpose));
  const readTable = vi.fn(async (_owner: string, table: string) => ({ table, fingerprint: 'f', rows: options.rows?.[table] ?? [] }));
  const prisma = { $transaction: async (work: (tx: unknown) => unknown) => work({}) };
  const layer = new CrossConditionDataLayer(prisma as never, { authorize } as never, { readTable } as never);
  return { layer, authorize, readTable };
}

describe('CrossConditionDataLayer.extract (M11.1 Stage A)', () => {
  it('refuses a malformed window before any decision or read', async () => {
    const { layer, authorize, readTable } = build();
    for (const window of [{ from: '2026-13-01', to: '2026-12-01' }, { from: '2026-02-30', to: '2026-03-01' }, { from: '2026-06-01', to: '2026-01-01' }, { from: 'x', to: 'y' }]) {
      const result = await layer.extract(OWNER, window, TODAY);
      expect(result, JSON.stringify(window)).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW' });
    }
    expect((await layer.extract(OWNER, WINDOW, 'today')).status).toBe('NOT_AUTHORIZED');
    expect(authorize).not.toHaveBeenCalled();
    expect(readTable).not.toHaveBeenCalled();
  });

  it('accepts only real calendar days, in order', () => {
    expect(validWindow({ from: '2026-02-28', to: '2026-02-28' })).toBe(true);
    expect(validWindow({ from: '2028-02-29', to: '2028-03-01' })).toBe(true);
    expect(validWindow({ from: '2027-02-29', to: '2027-03-01' })).toBe(false);
    expect(validWindow({ from: '2026-04-31', to: '2026-05-01' })).toBe(false);
  });

  it('asks once, for every scope it reads, as the owner, for the cross-condition purpose, then once for her lifestyle scopes under her own choice (H1, ADR-117)', async () => {
    const { layer, authorize } = build();
    await layer.extract(OWNER, WINDOW, TODAY);
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(authorize.mock.calls[1][1]).toMatchObject({ actorId: OWNER, ownerId: OWNER, action: 'READ', purpose: 'LIFESTYLE_INSIGHTS' });
    expect([...authorize.mock.calls[1][1].requiredScopes].sort()).toEqual([...LIFESTYLE_SCOPES].sort());
    expect(authorize.mock.calls[0][1]).toMatchObject({
      actorId: OWNER, ownerId: OWNER, resourceType: 'CROSS_CONDITION_DATASET', resourceId: 'cxi-dataset/1', action: 'READ', purpose: 'CROSS_CONDITION_INTELLIGENCE',
    });
    expect([...authorize.mock.calls[0][1].requiredScopes].sort()).toEqual([...READABLE_SCOPES].sort());
  });

  it('refuses everything after a single decision when consent is not in force, and reports every domain as denied', async () => {
    for (const reason of ['CONSENT_NOT_GRANTED', 'CONSENT_EXPIRED', 'RECONSENT_REQUIRED', 'NO_ACTIVE_POLICY']) {
      const { layer, authorize, readTable } = build({ decide: () => ({ authorized: false, reason }) });
      const result = await layer.extract(OWNER, WINDOW, TODAY);
      expect(result, reason).toMatchObject({ status: 'NOT_AUTHORIZED', reason });
      expect(authorize).toHaveBeenCalledTimes(1);
      expect(readTable).not.toHaveBeenCalled();
      if (result.status !== 'NOT_AUTHORIZED') throw new Error('unreachable');
      expect(result.domains.filter((domain) => domain.status === 'DENIED')).toHaveLength(READABLE_DOMAINS.length);
      expect(result.domains.filter((domain) => domain.status === 'NOT_IN_VERSION_1')).toHaveLength(UNAVAILABLE_DOMAINS.length);
    }
  });

  it('drops only the domains of a refused scope, names the reason, and never reads them', async () => {
    const { layer, authorize, readTable } = build({
      decide: (scopes, purpose) => (purpose !== 'LIFESTYLE_INSIGHTS' && (scopes.length > 1 || scopes[0] === 'LAB_RESULTS') ? { authorized: false, reason: scopes.length > 1 ? 'DATA_USE_NOT_PERMITTED' : 'SCOPE_NOT_GRANTED' } : { authorized: true, reason: 'RESOURCE_OWNER' }),
    });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    expect(authorize).toHaveBeenCalledTimes(2 + READABLE_SCOPES.length);
    const labs = result.domains.find((domain) => domain.report.domain === 'laboratory-results')!;
    expect(labs.report).toMatchObject({ status: 'DENIED', reason: 'SCOPE_NOT_GRANTED', read: 0, kept: 0 });
    expect(readTable.mock.calls.map((call) => call[1])).not.toContain('LaboratoryResult');
    expect(readTable).toHaveBeenCalledTimes(READABLE_DOMAINS.length - 1);
    expect(result.domains.filter((domain) => domain.report.status === 'READ')).toHaveLength(READABLE_DOMAINS.length - 1);
  });

  it('reads her sleep, activity and wellbeing records only when she has made her own separate choice, and names them when she has not (H1, ADR-117)', async () => {
    const { layer, readTable } = build({ decide: (_scopes, purpose) => (purpose === 'LIFESTYLE_INSIGHTS' ? { authorized: false, reason: 'CONSENT_NOT_GRANTED' } : { authorized: true, reason: 'RESOURCE_OWNER' }) });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    const lifestyle = READABLE_DOMAINS.filter((domain) => domain.purpose === 'LIFESTYLE_INSIGHTS');
    expect(lifestyle.map((domain) => domain.key).sort()).toEqual(['activity', 'hydration', 'sleep', 'wellbeing-check-ins']);
    for (const domain of lifestyle) {
      expect(result.domains.find((item) => item.report.domain === domain.key)!.report, domain.key).toMatchObject({ status: 'DENIED', reason: 'CONSENT_NOT_GRANTED', read: 0, kept: 0 });
      expect(readTable.mock.calls.map((call) => call[1])).not.toContain(domain.table);
    }
    expect(readTable).toHaveBeenCalledTimes(READABLE_DOMAINS.length - lifestyle.length);
  });

  it('never reads her lifestyle records when the cross-condition consent itself is not in force, whatever her lifestyle choice', async () => {
    const { layer, readTable } = build({ decide: (_scopes, purpose) => (purpose === 'LIFESTYLE_INSIGHTS' ? { authorized: true, reason: 'RESOURCE_OWNER' } : { authorized: false, reason: 'CONSENT_NOT_GRANTED' }) });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    expect(result).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'CONSENT_NOT_GRANTED' });
    expect(readTable).not.toHaveBeenCalled();
  });

  it('refuses everything when consent turns out not to be in force while the scopes are asked one by one', async () => {
    const { layer, readTable } = build({ decide: (scopes) => ({ authorized: false, reason: scopes.length > 1 ? 'DATA_USE_NOT_PERMITTED' : 'CONSENT_NOT_GRANTED' }) });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    expect(result).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'CONSENT_NOT_GRANTED' });
    expect(readTable).not.toHaveBeenCalled();
  });

  it('reads each permitted table with exactly the registry columns, and nothing it does not list', async () => {
    const { layer, readTable } = build();
    await layer.extract(OWNER, WINDOW, TODAY);
    expect(readTable).toHaveBeenCalledTimes(READABLE_DOMAINS.length);
    for (const domain of READABLE_DOMAINS) {
      const call = readTable.mock.calls.find((entry) => entry[1] === domain.table) as unknown as [string, string, readonly string[]];
      expect(call[0]).toBe(OWNER);
      expect(call[2], domain.table).toEqual(domain.columns);
    }
  });

  it('applies the trust filter and counts what it leaves out', async () => {
    const trust = { revision: 1, inputChannel: 'FORM' };
    const { layer } = build({
      rows: {
        SymptomEntry: [
          { id: 's1', ...trust, source: 'USER_ENTERED', verification: 'UNVERIFIED' },
          { id: 's2', ...trust, source: 'USER_ENTERED', verification: 'REJECTED' },
          { id: 's3', ...trust, source: 'USER_ENTERED', verification: 'REJECTED' },
        ],
        LaboratoryResult: [{ id: 'l1', ...trust, source: 'AI_EXTRACTED', verification: 'UNVERIFIED' }, { id: 'l2', ...trust, source: 'AI_EXTRACTED', verification: 'USER_CONFIRMED' }],
        Allergy: [{ id: 'a1', ...trust, source: 'USER_ENTERED', verification: 'UNVERIFIED', assessment: 'REFUTED' }],
      },
    });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    const by = (name: string) => result.domains.find((domain) => domain.report.domain === name)!;
    expect(by('symptoms').report).toMatchObject({ status: 'READ', read: 3, kept: 1, excluded: { REJECTED: 2 } });
    expect(by('symptoms').rows.map((row) => row.id)).toEqual(['s1']);
    expect(by('laboratory-results').report).toMatchObject({ read: 2, kept: 1, excluded: { UNCONFIRMED_EXTRACTION: 1 } });
    expect(by('allergies').report).toMatchObject({ read: 1, kept: 0, excluded: { REFUTED: 1 } });
  });

  it('reports the domains version 1 does not read, by key, and never reads them', async () => {
    const { layer, readTable } = build();
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    const withheld = result.domains.filter((domain) => domain.report.status === 'NOT_IN_VERSION_1');
    expect(withheld.map((domain) => domain.report.domain).sort()).toEqual(UNAVAILABLE_DOMAINS.map((domain) => domain.key).sort());
    for (const domain of withheld) expect(domain.report).toMatchObject({ table: null, read: 0, kept: 0, excluded: {} });
    expect(readTable.mock.calls.map((call) => call[1]).sort()).toEqual(READABLE_DOMAINS.map((domain) => domain.table).sort());
  });

  it('carries the versions a finding will have to record', async () => {
    const { layer } = build();
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    expect(result.header).toMatchObject({ contract: 'cxi-dataset/1', layerVersion: 1, window: WINDOW, evaluationDate: TODAY, fingerprint: null });
    expect(result.header.versions.layer).toBe(1);
    expect(result.header.versions.unitRegistry).toBe(UNIT_REGISTRY_VERSION);
    expect(Object.keys(result.header.versions.vocabularies)).toEqual(expect.arrayContaining(['symptom', 'laboratory-test']));
    expect(Object.keys(result.header.versions.vocabularies)).toEqual(Object.keys(result.header.versions.vocabularies).sort());
  });

  it('produces a quality block the contract accepts', async () => {
    const { layer } = build({ rows: { SymptomEntry: [{ id: 's1', revision: 1, source: 'USER_ENTERED', verification: 'REJECTED', inputChannel: 'FORM' }] } });
    const result = await layer.extract(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    const dataset: CxiDataset = { header: result.header, observations: [], spans: [], quality: { domains: result.domains.map((domain) => domain.report), placement: {}, effectiveWindow: result.header.window, duplicates: { excludedByReader: true, counted: false }, truncated: false, unusableDates: 0 } };
    expect(datasetProblems(dataset)).toEqual([]);
  });
});

describe('CrossConditionDataLayer.build (M11.1 Stage C)', () => {
  const weight = { id: 'm1', revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', type: 'WEIGHT', value: 61.5, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: '2026-03-01', measuredPrecision: 'DAY' };

  it('gives the aligned dataset with its fingerprint, and the contract accepts it', async () => {
    const { layer } = build({ rows: { Measurement: [weight] } });
    const result = await layer.build(OWNER, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    expect(result.dataset.header.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.dataset.observations).toHaveLength(1);
    expect(result.dataset.observations[0].quantity?.canonical).toEqual({ value: '61500', unit: 'g' });
    expect(datasetProblems(result.dataset)).toEqual([]);
  });

  it('the same records give the same fingerprint; another record, window, or evaluation date another', async () => {
    const fingerprint = async (rows: Array<Record<string, unknown>>, window = WINDOW, today = TODAY) => {
      const result = await build({ rows: { Measurement: rows } }).layer.build(OWNER, window, today);
      if (result.status !== 'OK') throw new Error('refused');
      return result.dataset.header.fingerprint;
    };
    const first = await fingerprint([weight]);
    expect(await fingerprint([weight])).toBe(first);
    expect(await fingerprint([{ ...weight, value: 61.6 }])).not.toBe(first);
    expect(await fingerprint([{ ...weight, revision: 2 }])).not.toBe(first);
    expect(await fingerprint([weight], { from: '2026-01-01', to: '2026-06-29' })).not.toBe(first);
    expect(await fingerprint([weight], WINDOW, '2026-07-02')).not.toBe(first);
  });

  it('passes a refusal through unchanged, with nothing read', async () => {
    const { layer, readTable } = build({ decide: () => ({ authorized: false, reason: 'CONSENT_NOT_GRANTED' }) });
    expect(await layer.build(OWNER, WINDOW, TODAY)).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'CONSENT_NOT_GRANTED' });
    expect(await build().layer.build(OWNER, { from: '2026-06-01', to: '2026-01-01' }, TODAY)).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW' });
    expect(readTable).not.toHaveBeenCalled();
  });

  it('refuses a stored row without its identifier or provenance, saying nothing else about the records', async () => {
    const { layer } = build({ rows: { Measurement: [{ ...weight, source: '', id: 'm1' }] } });
    await expect(layer.build(OWNER, WINDOW, TODAY)).rejects.toThrow(/source row without/);
  });
});
