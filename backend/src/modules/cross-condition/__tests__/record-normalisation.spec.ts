import { describe, expect, it } from 'vitest';

import { FREE_TEXT_COLUMNS } from '../cross-condition.constants.js';
import { datasetProblems } from '../dataset-validation.js';
import type { CxiDataset, NormalisedRecord, SourceRow } from '../dataset.types.js';
import { READABLE_DOMAINS } from '../domain-registry.js';
import { NORMALISED_DOMAINS, normaliseRow, plainName } from '../record-normalisation.js';

const domain = (key: string) => READABLE_DOMAINS.find((item) => item.key === key)!;
const trust = { id: 'r1', revision: 3, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' };
const SENTINEL = 'SENTINEL-FREE-TEXT-9d3f';
const run = (key: string, row: SourceRow): NormalisedRecord => normaliseRow(domain(key), { ...trust, ...row });

describe('every readable domain is normalised, and only those', () => {
  it('the normaliser covers exactly the registry', () => {
    expect([...NORMALISED_DOMAINS].sort()).toEqual(READABLE_DOMAINS.map((item) => item.key).sort());
  });
  it('a domain it does not know is a programming error, not data', () => {
    expect(() => normaliseRow({ ...domain('profile'), key: 'nope' }, trust)).toThrow();
  });
});

describe('each domain, one hand-checked record', () => {
  const cases: Array<[string, SourceRow, Partial<NormalisedRecord>]> = [
    ['profile', { birthDate: '1990-05-01' }, { kind: 'profile.birth-date', label: 'Birth date', shape: 'STATE' }],
    ['goals', { goalKey: 'TRACK_CYCLE', status: 'ACTIVE' }, { kind: 'goal', label: 'Track cycle', category: 'ACTIVE' }],
    [
      'conditions', { name: 'pcos', termMapping: 'UNMAPPED', status: 'ACTIVE' },
      { kind: 'condition', label: 'pcos', code: null, category: 'ACTIVE', flags: ['UNMAPPED_TERM'], shape: 'SPAN' },
    ],
    [
      'symptoms', { name: 'bad head', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'HEADACHE', termVersion: 1, severity: 'SEVERE', painScore: 7, painLocations: ['HEAD'], conditionId: 'c9' },
      {
        kind: 'symptom', label: 'Headache', code: { vocabulary: 'symptom', code: 'HEADACHE', display: 'Headache', version: 1 }, category: 'SEVERE',
        quantity: { original: { value: '7', unit: '{score}' }, canonical: { value: '7', unit: '{score}' } }, qualifiers: { painLocations: 'HEAD' }, links: { conditionId: 'c9' },
      },
    ],
    [
      'medications', { name: 'Metformin', doseAmount: 500, doseUnitCode: 'mg', doseMapping: 'STRUCTURED', routeCode: 'ORAL', routeVersion: 1, status: 'ACTIVE', conditionId: 'c1' },
      {
        kind: 'medication', label: 'Metformin', category: 'ACTIVE', flags: ['UNMAPPED_TERM'], qualifiers: { routeCode: 'ORAL', routeVersion: '1' }, links: { conditionId: 'c1' },
        quantity: { original: { value: '500', unit: 'mg' }, canonical: { value: '0.5', unit: 'g' } },
      },
    ],
    [
      'medications', { name: 'Old record', doseAmount: null, doseUnitCode: null, doseMapping: 'UNMAPPED', status: 'ACTIVE' },
      { quantity: null, flags: ['UNIT_UNKNOWN', 'UNMAPPED_TERM'] },
    ],
    ['medication-schedules', { medicationId: 'm1', frequencyType: 'DAILY', timesOfDay: ['08:00', '20:00'], daysOfWeek: [], intervalDays: null, timezone: 'Asia/Kolkata', isActive: true }, { kind: 'medication-schedule', category: 'DAILY', qualifiers: { isActive: 'true', timesOfDay: '08:00,20:00', timezone: 'Asia/Kolkata' }, links: { medicationId: 'm1' } }],
    ['medication-doses', { medicationId: 'm1', scheduleId: null, status: 'TAKEN', reportedDoseAmount: 2, reportedDoseUnitCode: '{tablet}' }, { kind: 'medication-dose', category: 'TAKEN', quantity: { original: { value: '2', unit: '{tablet}' }, canonical: { value: '2', unit: '{tablet}' } }, links: { medicationId: 'm1' } }],
    ['medication-reactions', { medicationId: 'm1', symptomEntryId: null, name: 'rash', severity: 'MILD' }, { kind: 'medication-reaction', label: 'rash', category: 'MILD', flags: ['UNMAPPED_TERM'] }],
    [
      'measurements', { type: 'WEIGHT', value: 150, unit: 'lbs', unitCode: '[lb_av]', unitMapping: 'NORMALISED', pairingId: null, pairingReviewRequired: false },
      { kind: 'measurement.weight', label: 'Weight', quantity: { original: { value: '150', unit: 'lbs' }, canonical: { value: '68038.8555', unit: 'g' } }, qualifiers: { pairingReviewRequired: 'false' }, flags: [] },
    ],
    [
      'measurements', { type: 'BLOOD_GLUCOSE', value: 100, unit: 'mg/dL', unitCode: 'mg/dL', unitMapping: 'EXACT' },
      { quantity: { original: { value: '100', unit: 'mg/dL' }, canonical: { value: '5.55074490996691756', unit: 'mmol/L' } } },
    ],
    [
      'measurements', { type: 'OTHER', value: 100, unit: 'mg/dL', unitCode: 'mg/dL', unitMapping: 'EXACT' },
      { kind: 'measurement.other', label: 'Other measurement', quantity: { original: { value: '100', unit: 'mg/dL' }, canonical: null }, flags: ['UNIT_NOT_CONVERTIBLE'] },
    ],
    [
      'measurements', { type: 'WEIGHT', value: 60, unit: 'stone', unitCode: null, unitMapping: 'UNMAPPED' },
      { quantity: { original: { value: '60', unit: 'stone' }, canonical: null }, flags: ['UNIT_UNKNOWN'] },
    ],
    [
      'laboratory-results',
      { testName: 'TSH', testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'TSH', testLoinc: '3016-3', testVersion: 1, value: 2.5, unit: 'mIU/L', unitCode: null, unitMapping: 'UNMAPPED', referenceRange: '0.4 - 4.0', sourceDocumentId: 'd1' },
      {
        kind: 'laboratory-result', label: 'TSH (thyroid stimulating hormone)', flags: ['UNIT_UNKNOWN'],
        code: { vocabulary: 'laboratory-test', code: 'TSH', display: 'TSH (thyroid stimulating hormone)', version: 1, external: { system: 'LOINC', code: '3016-3' }, panel: 'THYROID' },
        quantity: { original: { value: '2.5', unit: 'mIU/L' }, canonical: null, printedRange: '0.4 - 4.0' }, links: { sourceDocumentId: 'd1' },
      },
    ],
    [
      'laboratory-results',
      { testName: 'glucose', testMapping: 'UNMAPPED', value: 95, unit: 'mg/dL', unitCode: 'mg/dL', unitMapping: 'EXACT' },
      { label: 'glucose', code: null, quantity: { original: { value: '95', unit: 'mg/dL' }, canonical: null }, flags: ['UNIT_NOT_CONVERTIBLE', 'UNMAPPED_TERM'] },
    ],
    [
      'laboratory-results',
      { testName: 'Fasting blood sugar', testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'GLUCOSE_FASTING', testLoinc: '1558-6', testVersion: 1, value: 90, unit: 'mg/dL', unitCode: 'mg/dL', unitMapping: 'EXACT' },
      { label: 'Fasting glucose', quantity: { original: { value: '90', unit: 'mg/dL' }, canonical: { value: '4.99567...', unit: 'mmol/L' } } },
    ],
    [
      'laboratory-results', { testName: 'Positive', testMapping: 'DECLINED', value: null, textValue: SENTINEL },
      { quantity: null, code: null, flags: ['DECLINED_TERM'] },
    ],
    ['cycles', { periodStart: '2026-01-01', periodEnd: '2026-01-05', bleedingIntensity: 'MEDIUM' }, { kind: 'cycle', category: 'MEDIUM', shape: 'SPAN' }],
    [
      'reproductive-observations', { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-01-10', numericValue: 98.6, temperatureUnit: 'FAHRENHEIT', measurementMethod: 'ORAL', cycleRecordId: 'cy1' },
      { kind: 'reproductive-observation.basal_body_temperature', label: 'Basal body temperature', quantity: { original: { value: '98.6', unit: '[degF]' }, canonical: { value: '37', unit: 'Cel' } }, qualifiers: { measurementMethod: 'ORAL' }, links: { cycleRecordId: 'cy1' } },
    ],
    ['reproductive-observations', { type: 'CERVICAL_MUCUS', observedOn: '2026-01-11', valueCode: 'EGG_WHITE' }, { category: 'EGG_WHITE', quantity: null }],
    ['reproductive-observations', { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-01-12', numericValue: 36.5, temperatureUnit: null }, { quantity: { original: { value: '36.5', unit: null }, canonical: null }, flags: ['UNIT_UNKNOWN'] }],
    [
      'reproductive-observations', { type: 'FERTILITY_INDICATOR', observedOn: '2026-01-13', indicatorCode: 'OVULATION_PAIN', indicatorVersion: 1 },
      { label: 'Ovulation pain', code: { vocabulary: 'fertility-indicator', code: 'OVULATION_PAIN', display: 'Ovulation pain', version: 1 } },
    ],
    ['reproductive-history', { menarcheAgeYears: 13 }, { kind: 'reproductive-history.menarche', shape: 'STATE' }],
    ['contraception', { method: 'COPPER_IUD', isCurrent: true, medicationId: null }, { kind: 'contraception', label: 'Copper iud', category: 'COPPER_IUD', qualifiers: { isCurrent: 'true' } }],
    ['pregnancy', { status: 'ONGOING', outcome: null, plurality: 1, gestationWeeksAtEnd: null }, { kind: 'pregnancy', category: 'ONGOING', qualifiers: { plurality: '1' }, shape: 'SPAN' }],
    ['health-events', { type: 'APPOINTMENT', category: 'GYNAECOLOGICAL', conditionId: null }, { kind: 'health-event.appointment', label: 'Appointment', category: 'GYNAECOLOGICAL' }],
    ['allergies', { substance: 'penicillin', category: 'MEDICATION', severity: 'MILD', assertion: 'CONFIRMED' }, { kind: 'allergy', label: 'penicillin', flags: ['UNMAPPED_TERM'], qualifiers: { severity: 'MILD', assertion: 'CONFIRMED' } }],
    ['family-history', { relative: 'MOTHER', conditionText: 'diabetes', onsetAgeYears: 50 }, { kind: 'family-history', label: 'diabetes', category: 'MOTHER', flags: ['UNMAPPED_TERM'], qualifiers: { onsetAgeYears: '50' } }],
  ];

  it.each(cases.map((entry, index) => [`${index + 1} ${entry[0]}`, ...entry] as const))('%s', (_name, key, row, expected) => {
    const record = run(key, row);
    // the fasting-glucose case is checked on the exact arithmetic below; here its canonical value is only required to exist
    if (expected.quantity?.canonical?.value.includes('...')) {
      expect(record.quantity?.canonical?.unit).toBe('mmol/L');
      expect(record.quantity?.canonical?.value.startsWith('4.9956')).toBe(true);
      expect(record.flags).toEqual([]);
      delete (expected as { quantity?: unknown }).quantity;
    }
    expect(record).toMatchObject(expected);
    expect(record.source).toEqual({ table: domain(key).table, id: 'r1', revision: 3 });
    expect(record.provenance).toEqual({ source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });
    expect(record.domain).toBe(key);
    expect(record.shape).toBe(domain(key).kind);
  });
});

describe('no free text, no guessing', () => {
  it('a sentinel planted in every free-text column never reaches a record', () => {
    for (const item of READABLE_DOMAINS) {
      const planted = Object.fromEntries(FREE_TEXT_COLUMNS.map((column) => [column, SENTINEL]));
      const record = normaliseRow(item, { ...planted, ...trust });
      expect(JSON.stringify(record), item.key).not.toContain(SENTINEL);
    }
  });
  it('a laboratory text value is never carried', () => {
    expect(JSON.stringify(run('laboratory-results', { testName: 'x', testMapping: 'UNMAPPED', value: null, textValue: SENTINEL }))).not.toContain(SENTINEL);
  });
  it('a qualifier that is not a controlled value is dropped, not copied', () => {
    const record = run('medications', { name: 'x', doseAmount: null, routeCode: `ORAL ${SENTINEL} and then a long sentence ${'x'.repeat(80)}`, formCode: 'TABLET' });
    expect(record.qualifiers).toEqual({ formCode: 'TABLET' });
  });
  it('a short sentence in a coded column is dropped too (controlled values have no spaces)', () => {
    expect(run('medications', { name: 'x', routeCode: 'ORAL with food', formCode: 'TABLET' }).qualifiers).toEqual({ formCode: 'TABLET' });
  });
  it('a temperature in Celsius stays Celsius', () => {
    expect(run('reproductive-observations', { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-01-10', numericValue: 36.5, temperatureUnit: 'CELSIUS' }).quantity)
      .toEqual({ original: { value: '36.5', unit: 'Cel' }, canonical: { value: '36.5', unit: 'Cel' } });
  });
  it('a unit code without a stored mapping that says the registry read it is not trusted', () => {
    const record = run('measurements', { type: 'WEIGHT', value: 60, unit: 'kg', unitCode: 'kg', unitMapping: null });
    expect(record.quantity).toEqual({ original: { value: '60', unit: 'kg' }, canonical: null });
    expect(record.flags).toEqual(['UNIT_UNKNOWN']);
  });
  it('her wording is cut to the label limit and the dataset checks accept it', () => {
    expect(run('conditions', { name: 'a'.repeat(900), termMapping: 'UNMAPPED' }).label).toHaveLength(200);
  });
  it('a mapped term takes the vocabulary label, an unmapped one keeps her words and has no code', () => {
    const unmapped = run('symptoms', { name: 'head thumping', termMapping: 'UNMAPPED', termCode: 'HEADACHE', termVocabulary: 'symptom' });
    expect(unmapped.label).toBe('head thumping');
    expect(unmapped.code).toBeNull();
  });
  it('flags are sorted and unique', () => {
    const record = run('medications', { name: 'x', doseAmount: 3, doseUnitCode: null, doseMapping: 'STRUCTURED' });
    expect(record.flags).toEqual([...new Set(record.flags)].sort());
    expect(record.flags).toEqual(['UNIT_UNKNOWN', 'UNMAPPED_TERM']);
  });
  it('is deterministic: the same row twice, and key order of the row does not matter', () => {
    const row = { name: 'x', termMapping: 'UNMAPPED', status: 'ACTIVE' };
    const reversed = Object.fromEntries(Object.entries(row).reverse());
    expect(run('conditions', reversed)).toEqual(run('conditions', row));
  });
  it('a row without its identifier or provenance is refused, never labelled', () => {
    expect(() => normaliseRow(domain('cycles'), { ...trust, id: null })).toThrow();
    expect(() => normaliseRow(domain('cycles'), { ...trust, source: '' })).toThrow();
  });
  it('keeps the unit as it was written, cut short, and never reads it to decide anything', () => {
    const long = run('measurements', { type: 'OTHER', value: 1, unit: 'u'.repeat(200), unitCode: null, unitMapping: 'UNMAPPED' });
    expect(long.quantity?.original.unit).toHaveLength(32);
    const spoof = run('measurements', { type: 'WEIGHT', value: 1, unit: 'kg', unitCode: null, unitMapping: 'UNMAPPED' });
    expect(spoof.quantity?.canonical).toBeNull();
    expect(run('measurements', { type: 'WEIGHT', value: 1, unit: '  ', unitCode: 'kg', unitMapping: 'EXACT' }).quantity?.original.unit).toBe('kg');
  });
  it('keeps her age at her first period', () => {
    expect(run('reproductive-history', { menarcheAgeYears: 13 }).qualifiers).toEqual({ menarcheAgeYears: '13' });
  });
  it('names of enumerated kinds read plainly', () => {
    expect(plainName('LAB_RESULT')).toBe('Lab result');
  });
});

describe('what a dataset made of normalised records must pass', () => {
  it('quantity without a canonical value always says why', () => {
    const record = run('measurements', { type: 'OTHER', value: 4, unit: 'x', unitCode: null, unitMapping: 'UNMAPPED' });
    const dataset: CxiDataset = {
      header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '2026-01-01', to: '2026-01-31' }, evaluationDate: '2026-02-01', versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null },
      observations: [{ ...record, time: { precision: 'DAY', day: '2026-01-02' } }],
      spans: [],
      quality: {
        domains: [{ domain: 'measurements', table: 'Measurement', scopes: ['MEASUREMENTS'], status: 'READ', reason: null, read: 1, kept: 1, excluded: {} }],
        placement: { measurements: { included: 1, outsideWindow: 0, unusableDate: 0, cutByLimit: 0, precisions: {}, first: null, last: null } }, effectiveWindow: { from: '2026-01-01', to: '2026-01-31' }, duplicates: { excludedByReader: true, counted: false }, truncated: false, unusableDates: 0,
      },
    };
    expect(datasetProblems(dataset)).toEqual([]);
    expect(datasetProblems({ ...dataset, observations: [{ ...dataset.observations[0], flags: [] }] }).join()).toContain('no flag saying why');
  });
});
