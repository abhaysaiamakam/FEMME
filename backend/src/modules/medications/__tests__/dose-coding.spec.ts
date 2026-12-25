import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { spellingRows } from '../../units/unit-conversion.js';
import { UNITS } from '../../units/unit-registry.js';
import { VOCABULARY_BY_KEY, normaliseTermText } from '../../vocabularies/vocabulary-registry.js';
import {
  DOSE_UNIT_KINDS,
  describeSchedule,
  readDoseAmount,
  readDoseUnit,
  readLegacyDose,
  resolveDose,
  resolveForm,
  resolveReportedDose,
  resolveRoute,
} from '../dose-coding.js';

/** The migrations were generated from registry version 1; a unit added later is not in them (it did not exist for them). */
const VERSION_1 = UNITS.filter((unit) => unit.since === 1);
const VERSION_1_CODES = new Set(VERSION_1.map((unit) => unit.code));
const ROOT = join(import.meta.dirname, '../../../..');
const MIGRATION = readFileSync(join(ROOT, 'prisma/migrations/20261207120000_structured_dosage/migration.sql'), 'utf8');

describe('dose amounts', () => {
  it.each([
    ['500', '500'], ['0.5', '0.5'], ['2.50', '2.5'], ['00500', '500'], ['12345678', '12345678'], ['0.000001', '0.000001'], ['1.123456', '1.123456'],
  ])('reads %s exactly as %s', (text, expected) => {
    expect(readDoseAmount(text)).toBe(expected);
  });

  it.each(['', ' ', ' 5', '5 ', '0', '0.0', '00', '-5', '+5', '5.', '.5', '1e3', '1,5', '1 5', '５', '½', '123456789', '1.1234567', 'NaN', 'Infinity', '5mg', '٣'])(
    'refuses %j', (text) => {
      expect(readDoseAmount(text)).toBeNull();
    });

  it('reads a JSON number only when its text is already a plain decimal, and nothing else', () => {
    expect(readDoseAmount(5)).toBe('5');
    expect(readDoseAmount(0.25)).toBe('0.25');
    for (const value of [1e21, 1e-7, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, null, undefined, {}, [], true]) {
      expect(readDoseAmount(value), JSON.stringify(value) ?? "undefined").toBeNull();
    }
  });
});

describe('dose units', () => {
  it('reads registry units of the kinds that can measure a dose', () => {
    expect(readDoseUnit('mg')?.code).toBe('mg');
    expect(readDoseUnit('MG')?.code).toBe('mg');
    expect(readDoseUnit('tablets')?.code).toBe('{tablet}');
    expect(readDoseUnit('IU')?.code).toBe('[IU]');
    expect(readDoseUnit('units')?.code).toBe("[arb'U]");
    expect(readDoseUnit('ml')?.code).toBe('mL');
    expect(readDoseUnit('l')?.code).toBe('L');
  });

  it('refuses units that are not doses and anything unknown', () => {
    for (const text of ['cm', 'kg/m2', '°C', 'mmHg', 'bpm', 'mmol/L', 'min', '%', 'steps', 'score', 'furlong', '', 'c', 'x'.repeat(65), 5, null]) {
      expect(readDoseUnit(text), String(text)).toBeNull();
    }
  });

  it('keeps every dose kind a real registry kind', () => {
    const kinds = new Set(UNITS.map((unit) => unit.kind));
    for (const kind of DOSE_UNIT_KINDS) expect(kinds.has(kind), kind).toBe(true);
  });

  it('reads a legacy dose only when both parts read exactly', () => {
    expect(readLegacyDose('2', 'tablets')).toMatchObject({ amount: '2', unit: { code: '{tablet}' } });
    expect(readLegacyDose('2 tablets', 'tablets')).toBeNull();
    expect(readLegacyDose('2', null)).toBeNull();
    expect(readLegacyDose(null, 'mg')).toBeNull();
  });
});

describe('resolveDose', () => {
  it('returns nothing when no dose field was sent', () => {
    expect(resolveDose({})).toBeUndefined();
  });

  it('writes the legacy text from the structured values', () => {
    const resolved = resolveDose({ doseAmount: '2.50', doseUnit: 'tablets' })!;
    expect(resolved).toMatchObject({ doseUnitCode: '{tablet}', doseMapping: 'STRUCTURED', dosage: '2.5', dosageUnit: 'tablet' });
    expect(resolved.doseAmount?.toString()).toBe('2.5');
    expect(resolveDose({ dosage: '2.50', dosageUnit: 'tablets' })).toEqual(resolved);
  });

  it('clears with both parts empty in either form', () => {
    for (const input of [{ doseAmount: null, doseUnit: null }, { dosage: null, dosageUnit: null }, { dosage: '', dosageUnit: ' ' }]) {
      expect(resolveDose(input)).toEqual({ doseAmount: null, doseUnitCode: null, doseMapping: null, dosage: null, dosageUnit: null });
    }
  });

  it.each([
    [{ doseAmount: '5' }], [{ doseUnit: 'mg' }], [{ dosage: '5' }], [{ dosageUnit: 'mg' }], [{ doseAmount: '5', doseUnit: null }], [{ doseAmount: null, doseUnit: 'mg' }],
    [{ doseAmount: '5', doseUnit: 'mg', dosage: '5', dosageUnit: 'mg' }], [{ doseAmount: '5', dosageUnit: 'mg' }],
    [{ doseAmount: 'five', doseUnit: 'mg' }], [{ doseAmount: '5', doseUnit: 'cm' }],
  ])('refuses %j with a clear message', (input) => {
    expect(() => resolveDose(input)).toThrow(BadRequestException);
  });
});

describe('route, form and reported dose', () => {
  it('reads a chosen route term or an exact legacy text, and refuses a guess or a disagreement', () => {
    expect(resolveRoute({})).toBeUndefined();
    expect(resolveRoute({ routeCode: 'ORAL' })).toEqual({ routeCode: 'ORAL', routeVersion: 1, route: 'By mouth' });
    expect(resolveRoute({ route: ' ORALLY ' })).toEqual({ routeCode: 'ORAL', routeVersion: 1, route: 'By mouth' });
    expect(resolveRoute({ route: null })).toEqual({ routeCode: null, routeVersion: null, route: null });
    expect(() => resolveRoute({ route: 'under the tongue' })).toThrow(BadRequestException);
    expect(() => resolveRoute({ routeCode: 'ORAL', route: 'Vaginal' })).toThrow(BadRequestException);
    expect(() => resolveRoute({ routeCode: 'oral' })).toThrow(BadRequestException);
    expect(() => resolveRoute({ routeCode: 'TABLET' })).toThrow(BadRequestException);
  });

  it('reads a form term only', () => {
    expect(resolveForm({})).toBeUndefined();
    expect(resolveForm({ formCode: 'TABLET' })).toEqual({ formCode: 'TABLET', formVersion: 1 });
    expect(resolveForm({ formCode: null })).toEqual({ formCode: null, formVersion: null });
    expect(() => resolveForm({ formCode: 'ORAL' })).toThrow(BadRequestException);
  });

  it('keeps a reported dose whole or empty', () => {
    expect(resolveReportedDose({})).toBeUndefined();
    expect(resolveReportedDose({ reportedDoseAmount: '250', reportedDoseUnit: 'mg' })).toMatchObject({ reportedDoseUnitCode: 'mg' });
    expect(resolveReportedDose({ reportedDoseAmount: null, reportedDoseUnit: null })).toEqual({ reportedDoseAmount: null, reportedDoseUnitCode: null });
    for (const input of [{ reportedDoseAmount: '1' }, { reportedDoseUnit: 'mg' }, { reportedDoseAmount: 'x', reportedDoseUnit: 'mg' }, { reportedDoseAmount: '1', reportedDoseUnit: 'cm' }]) {
      expect(() => resolveReportedDose(input), JSON.stringify(input)).toThrow(BadRequestException);
    }
  });
});

describe('describeSchedule', () => {
  it('summarises a schedule from its own fields', () => {
    const base = { timesOfDay: [] as string[], daysOfWeek: [] as number[], intervalDays: null };
    expect(describeSchedule({ ...base, frequencyType: 'DAILY', timesOfDay: ['20:00', '08:00'] })).toBe('Every day at 08:00, 20:00');
    expect(describeSchedule({ ...base, frequencyType: 'SELECTED_DAYS', daysOfWeek: [5, 1] })).toBe('On Mon, Fri');
    expect(describeSchedule({ ...base, frequencyType: 'WEEKLY', daysOfWeek: [3], timesOfDay: ['09:00'] })).toBe('Every week on Wed at 09:00');
    expect(describeSchedule({ ...base, frequencyType: 'EVERY_N_DAYS', intervalDays: 3 })).toBe('Every 3 days');
    expect(describeSchedule({ ...base, frequencyType: 'AS_NEEDED' })).toBe('As needed');
    expect(describeSchedule({ ...base, frequencyType: 'ONCE', timesOfDay: ['07:30'] })).toBe('Once at 07:30');
  });
});

describe('the migration backfill reads exactly as the code does', () => {
  const byText = (a: string[], b: string[]) => a.join('\u0000').localeCompare(b.join('\u0000'));
  const sqlRows = (table: 'g' | 's') =>
    [...MIGRATION.matchAll(new RegExp(`\\('${table}', '((?:[^']|'')*)', '((?:[^']|'')*)'\\)`, 'g'))].map((match) => [match[1].replace(/''/g, "'"), match[2].replace(/''/g, "'")]);

  it('carries every unit code with its kind', () => {
    const codes = [...MIGRATION.matchAll(/^\s+\('((?:[^']|'')*)', '([A-Z_]+)'\)[,;]?$/gm)].map((match) => [match[1].replace(/''/g, "'"), match[2]]);
    expect([...codes].sort(byText)).toEqual(VERSION_1.map((unit) => [unit.code, unit.kind]).sort(byText));
  });

  it.each([['g', false], ['s', true]] as const)('carries the %s spelling table row for row', (table, scoped) => {
    const expected = spellingRows(scoped).filter((row) => row.code !== null && VERSION_1_CODES.has(row.code)).map((row) => [row.spelling, row.code as string]);
    expect([...sqlRows(table)].sort(byText)).toEqual([...expected].sort(byText));
  });

  it('lists the same dose kinds as the code', () => {
    const listed = MIGRATION.match(/found_kind IN \(([^)]*)\)/)![1].split(',').map((item) => item.trim().replace(/'/g, ''));
    expect([...listed].sort()).toEqual([...DOSE_UNIT_KINDS].sort());
  });

  it('carries every unambiguous route spelling', () => {
    const vocabulary = VOCABULARY_BY_KEY.get('route')!;
    const expected = new Map<string, Set<string>>();
    for (const term of vocabulary.terms.filter((item) => item.status === 'ACTIVE')) {
      for (const spelling of [term.display, ...(term.synonyms ?? [])]) {
        const key = normaliseTermText(spelling);
        expected.set(key, (expected.get(key) ?? new Set()).add(term.code));
      }
    }
    const want = [...expected].filter(([, codes]) => codes.size === 1).map(([spelling, codes]) => `${spelling}|${[...codes][0]}|${vocabulary.version}`).sort();
    const have = [...MIGRATION.matchAll(/^\s+\('((?:[^']|'')*)', '([A-Z_]+)', '(?:[^']|'')*', (\d+)\)[,;]?$/gm)].map((match) => `${match[1].replace(/''/g, "'")}|${match[2]}|${match[3]}`).sort();
    expect(have).toEqual(want);
    expect(want.length).toBeGreaterThan(8);
  });
});
