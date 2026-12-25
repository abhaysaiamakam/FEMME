import { describe, expect, it } from 'vitest';

import type { CxiDataset } from '../dataset.types.js';
import { datasetFingerprint } from '../fingerprint.js';

const base = (): CxiDataset => ({
  header: {
    contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '2026-01-01', to: '2026-03-31' }, evaluationDate: '2026-04-01',
    versions: { layer: 1, unitRegistry: 2, vocabularies: { symptom: 1, 'laboratory-test': 1 } }, fingerprint: null,
  },
  observations: [{
    domain: 'measurements', kind: 'measurement.weight', label: 'Weight', code: null, category: null,
    quantity: { original: { value: '61.5', unit: 'kg' }, canonical: { value: '61500', unit: 'g' } },
    qualifiers: {}, links: {}, time: { precision: 'DAY', day: '2026-02-01' },
    source: { table: 'Measurement', id: 'm1', revision: 1 }, provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' }, flags: [],
  }],
  spans: [],
  quality: {
    domains: [], placement: {}, effectiveWindow: { from: '2026-01-01', to: '2026-03-31' }, duplicates: { excludedByReader: true, counted: false }, truncated: false, unusableDates: 0,
  },
});

const changed = (change: (value: CxiDataset) => void): string => {
  const value = base();
  change(value);
  return datasetFingerprint(value);
};

describe('the dataset fingerprint', () => {
  const original = datasetFingerprint(base());

  it('is a SHA-256 and does not move for the same dataset', () => {
    expect(original).toMatch(/^[0-9a-f]{64}$/);
    expect(datasetFingerprint(base())).toBe(original);
  });

  it('is pinned for a fixed dataset, so a change in how it is made cannot go unnoticed', () => {
    expect(original).toBe('c2df83eccbafe512a879abb8a7a68653d95cccf3498338f9b5483cf867892e2a') // confirmed by an independent canonical-JSON SHA-256 in Python;
  });

  it('ignores the fingerprint field itself and the order of keys', () => {
    expect(changed((value) => { value.header.fingerprint = 'a'.repeat(64); })).toBe(original);
    const reordered = base();
    reordered.observations[0] = Object.fromEntries(Object.entries(reordered.observations[0]).reverse()) as CxiDataset['observations'][number];
    expect(datasetFingerprint(reordered)).toBe(original);
  });

  it.each<[string, (value: CxiDataset) => void]>([
    ['a label', (value) => { value.observations[0].label = 'Weigh'; }],
    ['a value', (value) => { value.observations[0].quantity!.original.value = '61.6'; }],
    ['a canonical value', (value) => { value.observations[0].quantity!.canonical!.value = '61501'; }],
    ['a time', (value) => { value.observations[0].time = { precision: 'DAY', day: '2026-02-02' }; }],
    ['a precision', (value) => { value.observations[0].time = { precision: 'MONTH', month: '2026-02' }; }],
    ['a source id', (value) => { value.observations[0].source.id = 'm2'; }],
    ['a revision', (value) => { value.observations[0].source.revision = 2; }],
    ['a provenance', (value) => { value.observations[0].provenance.verification = 'CONFIRMED'; }],
    ['a flag', (value) => { value.observations[0].flags = ['COARSE_DATE']; }],
    ['a qualifier', (value) => { value.observations[0].qualifiers = { pairingReviewRequired: 'true' }; }],
    ['a link', (value) => { value.observations[0].links = { conditionId: 'c1' }; }],
    ['one record fewer', (value) => { value.observations = []; }],
    ['the window', (value) => { value.header.window.to = '2026-03-30'; }],
    ['the evaluation date', (value) => { value.header.evaluationDate = '2026-04-02'; }],
    ['the layer version', (value) => { value.header.layerVersion = 2; value.header.versions.layer = 2; }],
    ['the unit registry version', (value) => { value.header.versions.unitRegistry = 3; }],
    ['a vocabulary version', (value) => { value.header.versions.vocabularies.symptom = 2; }],
    ['the effective window', (value) => { value.quality.effectiveWindow.to = '2026-03-30'; value.quality.truncated = true; }],
    ['a count', (value) => { value.quality.unusableDates = 1; }],
  ])('moves with %s', (_name, change) => {
    expect(changed(change)).not.toBe(original);
  });

  it('refuses a value with no single form rather than guessing one', () => {
    expect(() => changed((value) => { (value.observations[0] as unknown as { x: number }).x = Number.NaN; })).toThrow();
  });
});
