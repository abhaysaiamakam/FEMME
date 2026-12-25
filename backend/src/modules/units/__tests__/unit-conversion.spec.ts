import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { Rational } from '../rational.js';
import { PREFERENCE_UNITS, UNITS, UNIT_BY_CODE, UNIT_KINDS, UNIT_REGISTRY_VERSION, unitsOfKind } from '../unit-registry.js';
import { UnitError, convertDecimal, convertExact, normaliseUnitText, resolveUnit, splitFeetInches } from '../unit-conversion.js';

const REFERENCE = join(import.meta.dirname, '../../../../test/reference');
interface Reference {
  units: Record<string, { kind: string; factor: string; offset: string }>;
  cases: Array<{ from: string; to: string; value: string; exact: string; places6: string; places2: string }>;
}
const reference = JSON.parse(readFileSync(join(REFERENCE, 'unit-conversions.reference.json'), 'utf8')) as Reference;

describe('the unit registry against an independent reference (HDF-031)', () => {
  it('is still the output of the reference script (regenerate with python3 backend/test/reference/unit_reference.py)', () => {
    let printed: string;
    try {
      printed = execFileSync('python3', [join(REFERENCE, 'unit_reference.py')], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    } catch (error) {
      throw new Error(`python3 is required to check the unit reference fixture: ${String(error)}`);
    }
    expect(printed).toBe(readFileSync(join(REFERENCE, 'unit-conversions.reference.json'), 'utf8'));
  });

  it('holds exactly the factors and offsets the reference derived from the definitions, for every convertible unit', () => {
    for (const [code, spec] of Object.entries(reference.units)) {
      const unit = UNIT_BY_CODE.get(code);
      expect(unit, code).toBeDefined();
      expect([unit!.kind, unit!.factorRatio.toFraction(), unit!.offsetRatio.toFraction()], code).toEqual([spec.kind, spec.factor, spec.offset]);
    }
  });

  it('converts every case of the reference exactly, in both exact and rounded form', () => {
    expect(reference.cases.length).toBeGreaterThan(1000);
    const failures: string[] = [];
    for (const item of reference.cases) {
      const result = convertExact(Rational.parseDecimal(item.value), item.from, item.to);
      if (result.toFraction() !== item.exact || result.toDecimal(6) !== item.places6 || result.toDecimal(2) !== item.places2) failures.push(`${item.value} ${item.from} -> ${item.to}`);
    }
    expect(failures).toEqual([]);
  });

  it('has every kind with more than one unit covered by the reference', () => {
    const covered = new Set(Object.values(reference.units).map((unit) => unit.kind));
    for (const kind of UNIT_KINDS) if (unitsOfKind(kind).length > 1) expect(covered.has(kind), kind).toBe(true);
  });
});

describe('golden conversions worked by hand', () => {
  it.each([
    ['70', 'kg', '[lb_av]', 4, '154.3236'],           // 70 / 0.45359237
    ['154.3236', '[lb_av]', 'kg', 4, '70.0000'],
    ['1', '[lb_av]', 'g', 8, '453.59237000'],
    ['170', 'cm', '[in_i]', 3, '66.929'],             // 170 / 2.54
    ['5', '[ft_i]', '[in_i]', 6, '60.000000'],
    ['1', '[ft_i]', 'cm', 4, '30.4800'],
    ['98.6', '[degF]', 'Cel', 6, '37.000000'],        // (98.6 - 32) x 5/9
    ['37', 'Cel', '[degF]', 4, '98.6000'],
    ['-40', 'Cel', '[degF]', 4, '-40.0000'],          // the two scales meet at -40
    ['0', 'Cel', '[degF]', 2, '32.00'],
    ['100', 'Cel', '[degF]', 2, '212.00'],
    ['5.5', 'mmol/L', 'mg/dL', 4, '99.0858'],         // 5.5 x 18.0156
    ['99', 'mg/dL', 'mmol/L', 4, '5.4952'],           // 99 / 18.0156 = 5.49523...
    ['1', 'h', 'min', 0, '60'],
    ['90', 'min', 'h', 1, '1.5'],
    ['2', 'wk', 'd', 0, '14'],
    ['500', 'mL', 'L', 1, '0.5'],
    ['1', '[foz_us]', 'mL', 7, '29.5735296'],         // 29.5735295625 rounded
    ['250', 'mg', 'g', 2, '0.25'],
    ['2500', 'ug', 'mg', 1, '2.5'],
    ['50', '%', '1', 2, '0.50'],
  ] as const)('%s %s is %s %s to %i places', (value, from, to, places, expected) => {
    expect(convertDecimal(value, from, to, places)).toBe(expected);
  });

  it('splits a length in inches into feet and inches, carrying a rounded-up twelve into the next foot', () => {
    expect(splitFeetInches(Rational.parseDecimal('67'), 1)).toEqual({ feet: 5, inches: '7.0', negative: false });
    expect(splitFeetInches(Rational.parseDecimal('59.96'), 1)).toEqual({ feet: 5, inches: '0.0', negative: false });
    expect(splitFeetInches(Rational.parseDecimal('11.96'), 1)).toEqual({ feet: 1, inches: '0.0', negative: false });
    expect(splitFeetInches(Rational.parseDecimal('0'), 1)).toEqual({ feet: 0, inches: '0.0', negative: false });
    expect(splitFeetInches(Rational.parseDecimal('-67'), 1)).toEqual({ feet: 5, inches: '7.0', negative: true });
    expect(splitFeetInches(Rational.parseDecimal('66.929'), 1)).toEqual({ feet: 5, inches: '6.9', negative: false });
  });
});

describe('what cannot be converted is refused, never approximated', () => {
  it.each([['kg', 'cm'], ['Cel', 'kg'], ['mg/dL', 'mg'], ['[pH]', '1'], ['{tablet}', '{capsule}'], ['[IU]', 'mg'], ['mm[Hg]', 'Cel'], ['/min', 'min'], ['{score}', '1']])('%s to %s', (from, to) => {
    expect(() => convertExact(Rational.ONE, from, to)).toThrow(expect.objectContaining({ code: 'UNITS_INCOMPATIBLE' }));
  });

  it('refuses an unknown unit code and a bad value', () => {
    expect(() => convertExact(Rational.ONE, 'furlong', 'm')).toThrow(expect.objectContaining({ code: 'UNIT_UNKNOWN' }));
    expect(() => convertExact(Rational.ONE, 'm', 'KG')).toThrow(UnitError);
    for (const value of ['', 'NaN', '1e3', 'abc', ' 1']) expect(() => convertDecimal(value, 'kg', 'g', 2), value).toThrow(expect.objectContaining({ code: 'VALUE_INVALID' }));
  });

  it('converts a unit to itself unchanged, even one that never converts', () => {
    for (const unit of UNITS) expect(convertExact(Rational.parseDecimal('12.5'), unit.code, unit.code).toFraction()).toBe('25/2');
  });
});

describe('properties over every convertible pair (seeded)', () => {
  const random = (() => {
    let state = 20261207;
    return () => ((state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296) / 4_294_967_296);
  })();
  const decimal = () => {
    const whole = Math.floor(random() * 10 ** (1 + Math.floor(random() * 9)));
    const places = Math.floor(random() * 7);
    const fraction = places ? `.${String(Math.floor(random() * 10 ** places)).padStart(places, '0')}` : '';
    return `${random() < 0.2 ? '-' : ''}${whole}${fraction}`;
  };
  const pairs = UNIT_KINDS.flatMap((kind) => {
    const units = unitsOfKind(kind);
    return units.flatMap((from) => units.map((to) => [from.code, to.code] as const));
  });

  it('round trips exactly, composes, and is monotone', () => {
    expect(pairs.length).toBeGreaterThan(70);
    for (let round = 0; round < 30; round += 1) {
      for (const [from, to] of pairs) {
        const value = Rational.parseDecimal(decimal());
        const there = convertExact(value, from, to);
        expect(convertExact(there, to, from).equals(value), `${from} ${to}`).toBe(true);
        const kind = UNIT_BY_CODE.get(from)!.kind;
        const third = unitsOfKind(kind)[Math.floor(random() * unitsOfKind(kind).length)].code;
        expect(convertExact(convertExact(value, from, third), third, to).equals(there), `${from} ${third} ${to}`).toBe(true);
        const larger = value.add(Rational.parseDecimal('0.001'));
        expect(convertExact(larger, from, to).compare(there), `${from} ${to}`).toBe(1);
      }
    }
  });

  it('is always exact: converting never produces a different value for the same input', () => {
    for (const [from, to] of pairs) {
      const value = Rational.parseDecimal('36.6');
      expect(convertExact(value, from, to).equals(convertExact(value, from, to))).toBe(true);
    }
  });
});

describe('recognising the text of a unit', () => {
  it('says EXACT for the UCUM code itself, NORMALISED for a known spelling, UNMAPPED for anything else', () => {
    expect(resolveUnit('kg')).toMatchObject({ status: 'EXACT', unit: { code: 'kg' } });
    expect(resolveUnit('KG')).toMatchObject({ status: 'NORMALISED', unit: { code: 'kg' } });
    expect(resolveUnit('°C')).toMatchObject({ status: 'NORMALISED', unit: { code: 'Cel' } });
    expect(resolveUnit('lbs')).toMatchObject({ status: 'NORMALISED', unit: { code: '[lb_av]' } });
    expect(resolveUnit('mg/dl')).toMatchObject({ status: 'NORMALISED', unit: { code: 'mg/dL' } });
    expect(resolveUnit('mmHg')).toMatchObject({ status: 'NORMALISED', unit: { code: 'mm[Hg]' } });
    expect(resolveUnit('bpm')).toMatchObject({ status: 'NORMALISED', unit: { code: '/min' } });
    expect(resolveUnit('furlong')).toEqual({ status: 'UNMAPPED', unit: null });
  });

  it('treats the micro sign, the Greek mu and the letter u alike, and refuses look-alikes that are different letters', () => {
    for (const spelling of ['µg', 'μg', 'mcg', 'MCG', 'ug']) expect(resolveUnit(spelling).unit?.code, spelling).toBe('ug');
    for (const lookalike of ['mg​', 'mgа', 'кg', 'kɢ', 'ｋｇ'.slice(0, 1)]) expect(resolveUnit(lookalike).status, lookalike).toBe('UNMAPPED');
    expect(resolveUnit('ｋｇ').unit?.code).toBe('kg');           // full-width letters are the same letters in Unicode compatibility form
    expect(resolveUnit('℃').unit?.code).toBe('Cel');
  });

  it('no longer accepts a bare c, f or u as a unit, anywhere (owner decision at the stage A gate)', () => {
    for (const spelling of ['c', 'C', 'f', 'F', 'u', 'U']) {
      expect(resolveUnit(spelling), spelling).toEqual({ status: 'UNMAPPED', unit: null });
      expect(resolveUnit(spelling, { kind: 'TEMPERATURE' }), `${spelling} in a temperature field`).toEqual({ status: 'UNMAPPED', unit: null });
    }
    expect(resolveUnit('°C').unit?.code).toBe('Cel');
    expect(resolveUnit('Celsius').unit?.code).toBe('Cel');
    expect(resolveUnit('[arb\'U]').unit?.display).toBe('unit (arbitrary)');
    expect(resolveUnit('units').unit?.code).toBe("[arb'U]");
  });

  it('accepts a bare l and the foot and inch marks only inside a field of the matching kind', () => {
    expect(resolveUnit('l')).toEqual({ status: 'UNMAPPED', unit: null });
    expect(resolveUnit('l', { kind: 'VOLUME' })).toMatchObject({ status: 'NORMALISED', unit: { code: 'L' } });
    expect(resolveUnit('l', { kind: 'LENGTH' })).toEqual({ status: 'UNMAPPED', unit: null });
    expect(resolveUnit('L')).toMatchObject({ status: 'EXACT', unit: { code: 'L' } });
    for (const [mark, code] of [["'", '[ft_i]'], ['"', '[in_i]']] as const) {
      expect(resolveUnit(mark), mark).toEqual({ status: 'UNMAPPED', unit: null });
      expect(resolveUnit(mark, { kind: 'LENGTH' }), mark).toMatchObject({ status: 'NORMALISED', unit: { code } });
      expect(resolveUnit(mark, { kind: 'VOLUME' }), mark).toEqual({ status: 'UNMAPPED', unit: null });
    }
    for (const unit of UNITS) {
      for (const alias of unit.scopedAliases) {
        expect(resolveUnit(alias).unit, `${alias} alone`).toBeNull();
        expect(resolveUnit(alias, { kind: unit.kind }).unit?.code, `${alias} in its own kind`).toBe(unit.code);
      }
    }
  });

  it('recognises a single character in another case only inside a field of its kind (an l, a G, an M)', () => {
    for (const [spelling, kind, code] of [['G', 'MASS', 'g'], ['M', 'LENGTH', 'm'], ['S', 'TIME', 's'], ['H', 'TIME', 'h'], ['D', 'TIME', 'd']] as const) {
      expect(resolveUnit(spelling), spelling).toEqual({ status: 'UNMAPPED', unit: null });
      expect(resolveUnit(spelling, { kind }), spelling).toMatchObject({ status: 'NORMALISED', unit: { code } });
      expect(resolveUnit(code), code).toMatchObject({ status: 'EXACT', unit: { code } });
    }
  });

  it('refuses a unit of another kind than the field holds, and accepts the right one', () => {
    expect(resolveUnit('kg', { kind: 'MASS' })).toMatchObject({ status: 'EXACT', unit: { code: 'kg' } });
    expect(resolveUnit('kg', { kind: 'LENGTH' })).toEqual({ status: 'UNMAPPED', unit: null });
    expect(resolveUnit('lbs', { kind: 'MASS' })).toMatchObject({ status: 'NORMALISED', unit: { code: '[lb_av]' } });
    expect(resolveUnit('lbs', { kind: 'LENGTH' })).toEqual({ status: 'UNMAPPED', unit: null });
    expect(resolveUnit('kg', { kind: 'NOT_A_KIND' })).toEqual({ status: 'UNMAPPED', unit: null });
    expect(resolveUnit('mmHg', { kind: 'PRESSURE' }).unit?.code).toBe('mm[Hg]');
  });

  it('is never fooled by whitespace, length or non-text', () => {
    expect(resolveUnit('  kg  ').unit?.code).toBe('kg');
    expect(resolveUnit('mg   /   dl').unit).toBeNull();
    for (const bad of [undefined, null, 5, {}, [], '', 'x'.repeat(65), 'kg'.repeat(40)]) expect(resolveUnit(bad), JSON.stringify(bad) ?? 'undefined').toEqual({ status: 'UNMAPPED', unit: null });
  });

  it('resolves every registered code and every alias to its own unit, so no spelling is ambiguous', () => {
    for (const unit of UNITS) {
      expect(resolveUnit(unit.code).unit?.code, unit.code).toBe(unit.code);
      for (const alias of unit.aliases) expect(resolveUnit(alias).unit?.code, `${alias} (${unit.code})`).toBe(unit.code);
    }
  });

  it('normalises text predictably', () => {
    expect(normaliseUnitText('  MG / DL ')).toBe('mg / dl');
    expect(normaliseUnitText('µg')).toBe('μg');
  });
});

describe('registry conformance', () => {
  it('has a version, unique well-formed codes, a source for every unit and sensible display digits', () => {
    expect(UNIT_REGISTRY_VERSION).toBe(2);
    // Version 2 added the year and nothing else (HDF-029).
    expect(UNITS.filter((unit) => unit.since !== 1).map((unit) => [unit.code, unit.since])).toEqual([['a', 2]]);
    expect(UNIT_BY_CODE.get('a')!.factorRatio.toFraction()).toBe('31557600/1');
    expect(new Set(UNITS.map((unit) => unit.code)).size).toBe(UNITS.length);
    for (const unit of UNITS) {
      expect(unit.code, unit.code).toMatch(/^[^\s]{1,16}$/);
      expect(unit.source.length, unit.code).toBeGreaterThan(10);
      expect(unit.display.length, unit.code).toBeGreaterThan(0);
      expect(Number.isInteger(unit.displayDecimals) && unit.displayDecimals >= 0 && unit.displayDecimals <= 6, unit.code).toBe(true);
      expect(UNIT_BY_CODE.get(unit.code)!.factorRatio.sign(), unit.code).toBe(1);
    }
  });

  it('has exactly one unit with factor 1 and offset 0 per convertible kind (its base), and a lone unit for every kind that never converts', () => {
    for (const kind of UNIT_KINDS) {
      const units = unitsOfKind(kind);
      if (units.length === 1) continue;
      expect(units.filter((unit) => unit.factorRatio.equals(Rational.ONE) && unit.offsetRatio.isZero()).length, kind).toBe(1);
    }
    for (const kind of ['PH', 'INTERNATIONAL_UNIT', 'ARBITRARY_UNIT', 'COUNT_TABLET', 'COUNT_CAPSULE', 'COUNT_PUFF', 'COUNT_DROP', 'COUNT_PATCH', 'COUNT_STEP', 'SCORE', 'PRESSURE', 'RATE_PER_MINUTE']) expect(unitsOfKind(kind)).toHaveLength(1);
  });

  it('maps every stored unit preference to a registry unit of the matching kind', () => {
    const kinds = { weight: 'MASS', height: 'LENGTH', temperature: 'TEMPERATURE', glucose: 'GLUCOSE_CONCENTRATION' } as const;
    for (const [group, options] of Object.entries(PREFERENCE_UNITS)) {
      for (const code of Object.values(options)) expect(UNIT_BY_CODE.get(code)?.kind, `${group} ${code}`).toBe(kinds[group as keyof typeof kinds]);
    }
  });

  it('carries no clinical range, threshold or judgement in any text', () => {
    const forbidden = /\b(normal|abnormal|healthy|unhealthy|high|low|dangerous|safe|should|must|diagnos)/i;
    for (const unit of UNITS) expect(`${unit.display} ${unit.source}`, unit.code).not.toMatch(forbidden);
  });
});
