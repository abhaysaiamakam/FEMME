import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MeasurementType } from '../../../generated/prisma/client.js';
import { MEASUREMENT_UNIT_RULES } from '../measurement-units.js';
import { codeOptionalUnit, codeUnit } from '../unit-coding.js';
import { NO_UNIT_PREFERENCES, buildUnitDisplay } from '../unit-display.js';
import { spellingRows } from '../unit-conversion.js';
import { UNITS, UNIT_BY_CODE } from '../unit-registry.js';

/** The migrations were generated from registry version 1; a unit added later is not in them (it did not exist for them). */
const VERSION_1 = UNITS.filter((unit) => unit.since === 1);
const VERSION_1_CODES = new Set(VERSION_1.map((unit) => unit.code));
const ROOT = join(import.meta.dirname, '../../../..');
const MIGRATION = readFileSync(join(ROOT, 'prisma/migrations/20261207100000_unit_codes/migration.sql'), 'utf8');

const byText = (a: string[], b: string[]) => a.join('\u0000').localeCompare(b.join('\u0000'));
const tuples = (table: 'g' | 's') =>
  [...MIGRATION.matchAll(new RegExp(`\\('${table}', '((?:[^']|'')*)', '((?:[^']|'')*)'\\)`, 'g'))].map((match) => [match[1].replace(/''/g, "'"), match[2].replace(/''/g, "'")]);

describe('the migration backfill reads units exactly as the registry does (M2.3 stage B)', () => {
  it('carries every unit code with its kind, and nothing else', () => {
    const codes = [...MIGRATION.matchAll(/^\s+\('((?:[^']|'')*)', '([A-Z_]+)'\)[,;]?$/gm)].map((match) => [match[1].replace(/''/g, "'"), match[2]]);
    expect([...codes].sort(byText)).toEqual(VERSION_1.map((unit) => [unit.code, unit.kind]).sort(byText));
  });

  it.each([
    ['g', false],
    ['s', true],
  ] as const)('carries the %s spelling table row for row', (table, scoped) => {
    const expected = spellingRows(scoped).filter((row) => row.code !== null && VERSION_1_CODES.has(row.code)).map((row) => [row.spelling, row.code as string]);
    expect([...tuples(table)].sort(byText)).toEqual([...expected].sort(byText));
    expect(expected.length).toBeGreaterThan(50);
  });
});

describe('measurement unit rules', () => {
  it('give every measurement type a rule, and only registered units of the type\'s kind', () => {
    expect(Object.keys(MEASUREMENT_UNIT_RULES).sort()).toEqual(Object.values(MeasurementType).sort());
    for (const [type, rule] of Object.entries(MEASUREMENT_UNIT_RULES)) {
      if (rule === null) {
        expect(type).toBe('OTHER');
        continue;
      }
      expect(rule.codes.length, type).toBeGreaterThan(0);
      for (const code of rule.codes) expect(UNIT_BY_CODE.get(code)?.kind, `${type} ${code}`).toBe(rule.kind);
    }
  });

  it('keep the display texts the service has always stored as the canonical unit text', () => {
    const shown = (type: MeasurementType) => MEASUREMENT_UNIT_RULES[type]!.codes.map((code) => UNIT_BY_CODE.get(code)!.display);
    expect(shown('WEIGHT')).toEqual(['kg', 'g', 'lb']);
    expect(shown('HEIGHT')).toEqual(['cm', 'm', 'in']);
    expect(shown('BLOOD_PRESSURE_SYSTOLIC')).toEqual(['mmHg']);
    expect(shown('BODY_TEMPERATURE')).toEqual(['°C', '°F']);
    expect(shown('BLOOD_GLUCOSE')).toEqual(['mg/dL', 'mmol/L']);
    expect(shown('HEART_RATE')).toEqual(['bpm']);
  });
});

describe('unit coding', () => {
  it('marks the code itself EXACT, a known spelling NORMALISED, anything else UNMAPPED with no code', () => {
    expect(codeUnit('kg')).toEqual({ unitCode: 'kg', unitMapping: 'EXACT' });
    expect(codeUnit('KG')).toEqual({ unitCode: 'kg', unitMapping: 'NORMALISED' });
    expect(codeUnit('°C')).toEqual({ unitCode: 'Cel', unitMapping: 'NORMALISED' });
    expect(codeUnit('furlong')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
    expect(codeUnit('')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
  });

  it('reads a short spelling only inside the matching kind', () => {
    expect(codeUnit('l')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
    expect(codeUnit('l', 'VOLUME')).toEqual({ unitCode: 'L', unitMapping: 'NORMALISED' });
    expect(codeUnit('l', 'MASS')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
    expect(codeUnit('kg', 'LENGTH')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
  });

  it('gives no coding at all when no unit was reported', () => {
    expect(codeOptionalUnit(null)).toEqual({ unitCode: null, unitMapping: null });
    expect(codeOptionalUnit(undefined)).toEqual({ unitCode: null, unitMapping: null });
    expect(codeOptionalUnit('mmol/L')).toEqual({ unitCode: 'mmol/L', unitMapping: 'EXACT' });
    expect(codeOptionalUnit('')).toEqual({ unitCode: null, unitMapping: 'UNMAPPED' });
  });
});

describe('display from preferences', () => {
  const prefs = { ...NO_UNIT_PREFERENCES };

  it('is absent with no preference for the kind, an unknown unit, no unit code, or a value that is not a decimal', () => {
    expect(buildUnitDisplay('70', 'kg', prefs)).toBeNull();
    expect(buildUnitDisplay('70', 'kg', { ...prefs, heightUnit: 'CM' })).toBeNull();
    expect(buildUnitDisplay('70', null, { ...prefs, weightUnit: 'LB' })).toBeNull();
    expect(buildUnitDisplay('70', 'nope', { ...prefs, weightUnit: 'LB' })).toBeNull();
    expect(buildUnitDisplay('seventy', 'kg', { ...prefs, weightUnit: 'LB' })).toBeNull();
    expect(buildUnitDisplay('1', 'mm[Hg]', { ...prefs, weightUnit: 'LB' })).toBeNull();
  });

  it.each([
    ['70', 'kg', { weightUnit: 'LB' }, '154.3', 'lb'],
    ['154.3', '[lb_av]', { weightUnit: 'KG' }, '69.99', 'kg'],
    ['37', 'Cel', { temperatureUnit: 'FAHRENHEIT' }, '98.6', '°F'],
    ['98.6', '[degF]', { temperatureUnit: 'CELSIUS' }, '37.0', '°C'],
    ['-40', 'Cel', { temperatureUnit: 'FAHRENHEIT' }, '-40.0', '°F'],
    ['5.5', 'mmol/L', { glucoseUnit: 'MG_DL' }, '99', 'mg/dL'],
    ['99', 'mg/dL', { glucoseUnit: 'MMOL_L' }, '5.5', 'mmol/L'],
    ['170', 'cm', { heightUnit: 'CM' }, '170.0', 'cm'],
  ] as const)('%s %s with %j shows %s %s', (value, code, preference, shown, unit) => {
    const display = buildUnitDisplay(value, code, { ...prefs, ...preference });
    expect(display).toMatchObject({ value: shown, unit, rounding: 'HALF_AWAY_FROM_ZERO', registryVersion: 2 });
  });

  it('marks whether it converted, and splits a height into feet and inches carrying a rounded-up inch', () => {
    expect(buildUnitDisplay('70', 'kg', { ...prefs, weightUnit: 'KG' })?.converted).toBe(false);
    expect(buildUnitDisplay('70', 'kg', { ...prefs, weightUnit: 'LB' })?.converted).toBe(true);
    expect(buildUnitDisplay('170', 'cm', { ...prefs, heightUnit: 'FT_IN' })?.feetAndInches).toEqual({ feet: 5, inches: '6.9' });
    // 182.87 cm is 71.99 in: the inches round up to 12 and carry into the foot (5 ft 12 in is 6 ft 0 in)
    expect(buildUnitDisplay('182.87', 'cm', { ...prefs, heightUnit: 'FT_IN' })?.feetAndInches).toEqual({ feet: 6, inches: '0.0' });
    expect(buildUnitDisplay('170', 'cm', { ...prefs, heightUnit: 'CM' })?.feetAndInches).toBeUndefined();
  });
});
