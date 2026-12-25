import { describe, expect, it } from 'vitest';

import type { CxiDataset } from '../dataset.types.js';
import { datasetProblems } from '../dataset-validation.js';

const place = (included: number) => ({ included, outsideWindow: 0, unusableDate: 0, cutByLimit: 0, precisions: {}, first: null, last: null });

const dataset = (change: (value: CxiDataset) => void = () => undefined): CxiDataset => {
  const value: CxiDataset = {
    header: {
      contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '2026-01-01', to: '2026-03-31' }, evaluationDate: '2026-04-01',
      versions: { layer: 1, unitRegistry: 2, vocabularies: { symptom: 1 } }, fingerprint: null,
    },
    observations: [{
      domain: 'measurements', kind: 'WEIGHT', label: 'Weight', code: null, category: null,
      quantity: { original: { value: '61.5', unit: 'kg' }, canonical: { value: '61.5', unit: 'kg' } },
      time: { precision: 'DATETIME', instant: '2026-02-01T08:00:00.000Z', day: '2026-02-01', zone: 'Asia/Kolkata' },
      source: { table: 'Measurement', id: 'm1', revision: 1 }, provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' }, flags: [], qualifiers: {}, links: {},
    }],
    spans: [{
      domain: 'conditions', kind: 'CONDITION', label: 'PCOS', code: null, category: 'ACTIVE',
      start: { precision: 'YEAR', year: 2024 }, end: null,
      source: { table: 'MedicalCondition', id: 'c1', revision: 2 }, provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' }, flags: ['COARSE_DATE', 'OPEN_ENDED'], qualifiers: {}, links: {},
    }],
    quality: {
      domains: [
        { domain: 'measurements', table: 'Measurement', scopes: ['MEASUREMENTS'], status: 'READ', reason: null, read: 2, kept: 1, excluded: { REJECTED: 1 } },
        { domain: 'conditions', table: 'MedicalCondition', scopes: ['CONDITIONS'], status: 'READ', reason: null, read: 1, kept: 1, excluded: {} },
        { domain: 'sleep', table: null, scopes: ['LIFESTYLE'], status: 'NOT_IN_VERSION_1', reason: 'withheld', read: 0, kept: 0, excluded: {} },
      ],
      placement: { measurements: place(1), conditions: place(1) }, effectiveWindow: { from: '2026-01-01', to: '2026-03-31' }, duplicates: { excludedByReader: true, counted: false }, truncated: false, unusableDates: 0,
    },
  };
  change(value);
  return value;
};

const problemsOf = (change: (value: CxiDataset) => void) => datasetProblems(dataset(change));

describe('dataset contract checks (cxi-dataset/1)', () => {
  it('accepts a sound dataset', () => {
    expect(datasetProblems(dataset())).toEqual([]);
  });

  it('refuses a time that says more than its precision', () => {
    expect(problemsOf((d) => { d.spans[0].start = { precision: 'YEAR', year: 2024, day: '2024-01-01' }; }).join()).toMatch(/YEAR time must not have day/);
    expect(problemsOf((d) => { d.spans[0].start = { precision: 'MONTH', month: '2024-02', day: '2024-02-01' }; }).join()).toMatch(/MONTH time must not have day/);
    expect(problemsOf((d) => { d.observations[0].time = { precision: 'DAY' }; }).join()).toMatch(/DAY time must have day/);
    expect(problemsOf((d) => { d.observations[0].time = { precision: 'DATETIME', day: '2026-02-01' }; }).join()).toMatch(/DATETIME time must have instant/);
    expect(problemsOf((d) => { d.observations[0].time = { precision: 'DATETIME', instant: '2026-02-01T08:00:00.000Z', day: '2026-02-01' }; }).join()).toMatch(/must have zone/);
    expect(problemsOf((d) => { d.observations[0].time = { precision: 'DAY', day: '2026-02-30x' }; }).join()).toMatch(/malformed day/);
  });

  it('refuses a span with no end that is not flagged open, and the reverse', () => {
    expect(problemsOf((d) => { d.spans[0].flags = ['COARSE_DATE']; }).join()).toMatch(/not flagged exactly one of open-ended or end not recorded/);
    expect(problemsOf((d) => { d.spans[0].end = { precision: 'YEAR', year: 2025 }; }).join()).toMatch(/flagged as without an end but has one/);
  });

  it('refuses a quantity with no canonical value and no reason', () => {
    expect(problemsOf((d) => { d.observations[0].quantity!.canonical = null; }).join()).toMatch(/no flag saying why/);
    expect(problemsOf((d) => { d.observations[0].quantity!.canonical = null; d.observations[0].flags = ['UNIT_NOT_CONVERTIBLE']; })).toEqual([]);
    expect(problemsOf((d) => { d.observations[0].quantity!.original.value = '6.1e1'; }).join()).toMatch(/not a plain decimal/);
  });

  it('refuses free-text keys anywhere in an entry', () => {
    expect(problemsOf((d) => { (d.observations[0] as unknown as Record<string, unknown>).notes = 'x'; }).join()).toMatch(/free-text key "notes"/);
    expect(problemsOf((d) => { (d.spans[0].source as unknown as Record<string, unknown>).description = 'x'; }).join()).toMatch(/free-text key "description"/);
  });

  it('refuses entries without a source record, without provenance, or with an unknown or repeated flag', () => {
    expect(problemsOf((d) => { d.observations[0].source.id = ''; }).join()).toMatch(/no source record/);
    expect(problemsOf((d) => { d.observations[0].provenance.verification = ''; }).join()).toMatch(/no provenance/);
    expect(problemsOf((d) => { d.observations[0].flags = ['MAYBE' as never]; }).join()).toMatch(/unknown flag/);
    expect(problemsOf((d) => { d.observations[0].flags = ['COARSE_DATE', 'COARSE_DATE']; }).join()).toMatch(/flag repeated/);
    expect(problemsOf((d) => { d.observations[0].label = ''; }).join()).toMatch(/label missing/);
    expect(problemsOf((d) => { d.observations[0].label = 'x'.repeat(201); }).join()).toMatch(/too long/);
  });

  it('refuses entries from a domain the quality block says was not read, or does not mention', () => {
    expect(problemsOf((d) => { d.observations[0].domain = 'sleep'; }).join()).toMatch(/not read/);
    expect(problemsOf((d) => { d.observations[0].domain = 'elsewhere'; }).join()).toMatch(/not in the quality block/);
  });

  it('refuses a quality block whose counts do not add up', () => {
    expect(problemsOf((d) => { d.quality.domains[0].kept = 2; }).join()).toMatch(/kept more than was read|read is not kept plus excluded/);
    expect(problemsOf((d) => { d.quality.domains[0].excluded = { REJECTED: 2 }; }).join()).toMatch(/read is not kept plus excluded/);
    expect(problemsOf((d) => { d.quality.domains[0].excluded = { REJECTED: 0 }; }).join()).toMatch(/zero or fractional|read is not kept/);
    expect(problemsOf((d) => { d.quality.domains[2].read = 3; }).join()).toMatch(/was not read has records/);
    expect(problemsOf((d) => { d.quality.domains[2].table = 'Anything'; }).join()).toMatch(/withheld domain names a table/);
    expect(problemsOf((d) => { d.quality.domains[0].table = null; }).join()).toMatch(/no table/);
    expect(problemsOf((d) => { d.quality.domains.push({ ...d.quality.domains[0] }); }).join()).toMatch(/reported twice/);
  });

  it('refuses a malformed header', () => {
    expect(problemsOf((d) => { d.header.contract = 'cxi-dataset/2'; }).join()).toMatch(/contract/);
    expect(problemsOf((d) => { d.header.layerVersion = 2; }).join()).toMatch(/layer version/);
    expect(problemsOf((d) => { d.header.window = { from: '2026-04-01', to: '2026-01-01' }; }).join()).toMatch(/window/);
    expect(problemsOf((d) => { d.header.evaluationDate = 'yesterday'; }).join()).toMatch(/evaluation date/);
    expect(problemsOf((d) => { d.header.fingerprint = 'abc'; }).join()).toMatch(/fingerprint/);
  });

  it('refuses an event with no time, but allows one for a state', () => {
    expect(problemsOf((d) => { d.observations[0].time = null; }).join()).toMatch(/an event with no time/);
    expect(problemsOf((d) => { d.observations[0].domain = 'family-history'; d.quality.domains[0].domain = 'family-history'; d.quality.placement = { 'family-history': place(1), conditions: place(1) }; d.observations[0].time = null; })).toEqual([]);
  });
  it('refuses an event placed outside the window', () => {
    expect(problemsOf((d) => { d.observations[0].time = { precision: 'DAY', day: '2025-01-01' }; }).join()).toMatch(/outside the window/);
  });
  it('refuses a span flagged as having no end that has one, flagged both ways, or with an unflagged missing start', () => {
    expect(problemsOf((d) => { d.spans[0].flags = ['COARSE_DATE', 'OPEN_ENDED', 'END_NOT_RECORDED']; }).join()).toMatch(/exactly one/);
    expect(problemsOf((d) => { d.spans[0].start = null; }).join()).toMatch(/start and its flag disagree/);
    expect(problemsOf((d) => { d.spans[0].flags = ['COARSE_DATE', 'OPEN_ENDED', 'START_NOT_RECORDED']; }).join()).toMatch(/start and its flag disagree/);
    expect(problemsOf((d) => { d.spans[0].start = null; d.spans[0].flags = ['OPEN_ENDED', 'START_NOT_RECORDED']; })).toEqual([]);
    expect(problemsOf((d) => { d.spans[0].start = null; d.spans[0].flags = ['END_NOT_RECORDED', 'START_NOT_RECORDED']; }).join()).toMatch(/neither start nor end/);
  });
  it('refuses placement that does not add up, or counts that disagree with the entries', () => {
    expect(problemsOf((d) => { d.quality.placement.measurements.outsideWindow = 1; }).join()).toMatch(/does not add up/);
    expect(problemsOf((d) => { d.quality.placement.measurements = place(0); d.quality.placement.measurements.unusableDate = 1; }).join()).toMatch(/included does not match/);
    expect(problemsOf((d) => { d.quality.unusableDates = 3; d.quality.placement.measurements.unusableDate = 0; }).join()).toMatch(/unusableDates is not the sum/);
    expect(problemsOf((d) => { delete d.quality.placement.conditions; }).join()).toMatch(/no placement/);
  });
  it('refuses records cut by the limit without saying the dataset was truncated', () => {
    expect(problemsOf((d) => { d.quality.domains[0].kept = 2; d.quality.domains[0].read = 3; d.quality.placement.measurements.cutByLimit = 1; }).join()).toMatch(/cut by the limit without saying/);
  });
  it('refuses a cut that does not say so, and a window that is not inside the one asked for', () => {
    expect(problemsOf((d) => { d.quality.effectiveWindow.from = '2026-02-01'; }).join()).toMatch(/without saying it was truncated/);
    expect(problemsOf((d) => { d.quality.truncated = true; d.quality.effectiveWindow.to = '2026-03-01'; }).join()).toMatch(/not inside/);
    expect(problemsOf((d) => { d.quality.truncated = true; }).join()).toMatch(/truncated with nothing cut/);
    expect(problemsOf((d) => { d.quality.effectiveWindow = { from: '2025-12-01', to: '2026-03-31' }; }).join()).toMatch(/not inside/);
    expect(problemsOf((d) => { d.quality.effectiveWindow = { from: 'x', to: 'y' }; }).join()).toMatch(/malformed effective window/);
    expect(problemsOf((d) => { d.quality.truncated = true; d.quality.effectiveWindow.from = '2026-01-15'; d.quality.placement.measurements = { ...place(1), cutByLimit: 0 }; d.quality.domains[0].kept = 2; d.quality.domains[0].read = 3; d.quality.placement.measurements.cutByLimit = 1; }).join()).not.toMatch(/truncated/);
  });
});
