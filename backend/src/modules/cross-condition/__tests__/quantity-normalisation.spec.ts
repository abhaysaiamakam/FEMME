import { describe, expect, it } from 'vitest';

import { Rational } from '../../units/rational.js';
import { convertExact } from '../../units/unit-conversion.js';
import { UNITS } from '../../units/unit-registry.js';
import { CANONICAL_PLACES, normaliseQuantity, plainDecimal } from '../quantity-normalisation.js';

const ANY = { type: 'ANY' } as const;

// Hand-checked against an independent exact-fraction calculation (Python `fractions`), 18 places, trailing zeros removed.
describe('exact conversion to the canonical unit', () => {
  const cases: Array<[string, string, string, string, string, Parameters<typeof normaliseQuantity>[2]]> = [
    ['150 lb', '150', '[lb_av]', '68038.8555', 'g', ANY],
    ['98.6 °F', '98.6', '[degF]', '37', 'Cel', ANY],
    ['-40 °F equals -40 °C', '-40', '[degF]', '-40', 'Cel', ANY],
    ['10 in', '10', '[in_i]', '0.254', 'm', ANY],
    ['7 ft', '7', '[ft_i]', '2.1336', 'm', ANY],
    ['2.5 weeks', '2.5', 'wk', '1512000', 's', ANY],
    ['75 %', '75', '%', '0.75', '1', ANY],
    ['100 mg/dL glucose', '100', 'mg/dL', '5.550744909966917560'.replace(/0+$/, ''), 'mmol/L', { type: 'GLUCOSE' }],
    ['180.156 mg/dL glucose is 10 mmol/L', '180.156', 'mg/dL', '10', 'mmol/L', { type: 'GLUCOSE' }],
    ['5.4 mmol/L stays', '5.4', 'mmol/L', '5.4', 'mmol/L', { type: 'GLUCOSE' }],
    ['500 µg', '500', 'ug', '0.0005', 'g', ANY],
    ['1 mg', '1', 'mg', '0.001', 'g', ANY],
  ];
  it.each(cases)('%s', (_name, value, unit, canonical, canonicalUnit, context) => {
    const { quantity, flags } = normaliseQuantity(value, unit, context);
    expect(flags).toEqual([]);
    expect(quantity).toEqual({ original: { value: plainDecimal(value), unit }, canonical: { value: canonical, unit: canonicalUnit } });
  });

  it('keeps a single-member kind as it is', () => {
    expect(normaliseQuantity('120', 'mm[Hg]', { type: 'KIND', kind: 'PRESSURE' }).quantity?.canonical).toEqual({ value: '120', unit: 'mm[Hg]' });
    expect(normaliseQuantity('72', '/min', { type: 'KIND', kind: 'RATE_PER_MINUTE' }).quantity?.canonical).toEqual({ value: '72', unit: '/min' });
    expect(normaliseQuantity('2', '{tablet}', ANY).quantity?.canonical).toEqual({ value: '2', unit: '{tablet}' });
  });

  it('is the exact inverse of the registry conversion for every convertible unit (round trip)', () => {
    for (const unit of UNITS) {
      for (const value of ['0', '1', '37.5', '-12.25', '1000.125']) {
        const out = normaliseQuantity(value, unit.code, { type: 'GLUCOSE' });
        if (!out.quantity?.canonical) continue;
        const back = convertExact(Rational.parseDecimal(out.quantity.canonical.value), out.quantity.canonical.unit, unit.code);
        // the only loss is the one rounding at 18 places, which is far below the value of the original
        const difference = back.sub(Rational.parseDecimal(value));
        const bound = Rational.of(1n, 10n ** BigInt(CANONICAL_PLACES - 3));
        expect(difference.compare(bound) <= 0 && difference.neg().compare(bound) <= 0, `${unit.code} ${value}`).toBe(true);
      }
    }
  });

  it('never uses floating point: 0.1 + 0.2 style values stay exact', () => {
    expect(normaliseQuantity('0.3', 'g', ANY).quantity?.canonical?.value).toBe('0.3');
    expect(normaliseQuantity('0.1', 'mg', ANY).quantity?.canonical?.value).toBe('0.0001');
    expect(normaliseQuantity('0.000001', 'ug', ANY).quantity?.canonical?.value).toBe('0.000000000001');
  });
});

describe('what is flagged and never forced', () => {
  it('a value with no unit is kept and flagged', () => {
    expect(normaliseQuantity('5', null, ANY)).toEqual({ quantity: { original: { value: '5', unit: null }, canonical: null }, flags: ['UNIT_UNKNOWN'] });
    expect(normaliseQuantity('5', '', ANY).flags).toEqual(['UNIT_UNKNOWN']);
    expect(normaliseQuantity('5', undefined, ANY).flags).toEqual(['UNIT_UNKNOWN']);
  });
  it('a unit the registry does not hold is kept and flagged, not read by spelling', () => {
    const out = normaliseQuantity('5', 'stone', ANY);
    expect(out.flags).toEqual(['UNIT_UNKNOWN']);
    expect(out.quantity).toEqual({ original: { value: '5', unit: 'stone' }, canonical: null });
  });
  it('no value means no quantity', () => {
    expect(normaliseQuantity(null, 'g', ANY)).toEqual({ quantity: null, flags: [] });
    expect(normaliseQuantity(undefined, 'g', ANY)).toEqual({ quantity: null, flags: [] });
    expect(normaliseQuantity(Number.NaN, 'g', ANY)).toEqual({ quantity: null, flags: [] });
    expect(normaliseQuantity('1e5', 'g', ANY)).toEqual({ quantity: null, flags: [] });
  });
  it('a unit of another kind than the field is not converted', () => {
    const out = normaliseQuantity('5', 'L', { type: 'KIND', kind: 'MASS' });
    expect(out.flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
    expect(out.quantity?.canonical).toBeNull();
    expect(out.quantity?.original).toEqual({ value: '5', unit: 'L' });
  });
  it('international and arbitrary units are never converted, anywhere', () => {
    for (const context of [ANY, { type: 'LABORATORY', glucoseTest: false }, { type: 'GLUCOSE' }] as const) {
      expect(normaliseQuantity('12', '[IU]', context).flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
      expect(normaliseQuantity('12', "[arb'U]", context).flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
    }
  });
  it('glucose units convert only where the field is glucose', () => {
    expect(normaliseQuantity('100', 'mg/dL', { type: 'LABORATORY', glucoseTest: false }).flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
    expect(normaliseQuantity('100', 'mg/dL', { type: 'LABORATORY', glucoseTest: true }).quantity?.canonical).not.toBeNull();
    expect(normaliseQuantity('100', 'mg/dL', ANY).flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
    expect(normaliseQuantity('100', 'mg/dL', { type: 'KIND', kind: 'GLUCOSE_CONCENTRATION' }).quantity?.canonical?.unit).toBe('mmol/L');
    expect(normaliseQuantity('100', 'mg/dL', { type: 'KIND', kind: 'MASS' }).flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
  });
  it('a value that rounding would erase is kept, not turned into zero', () => {
    const out = normaliseQuantity('0.0000000000000000001', 'ug', ANY);
    expect(out.flags).toEqual(['UNIT_NOT_CONVERTIBLE']);
    expect(out.quantity?.canonical).toBeNull();
    expect(normaliseQuantity('0', 'ug', ANY).quantity?.canonical).toEqual({ value: '0', unit: 'g' });
  });
});

describe('plain decimals', () => {
  it.each([[62.5, '62.5'], [37, '37'], [0, '0'], [-0, '0'], [0.000001, '0.000001'], [1234567.891234, '1234567.891234'], ['62.50', '62.5'], ['-0.0', '0']] as const)('%s', (input, expected) => {
    expect(plainDecimal(input)).toBe(expected);
  });
  it.each([[1e-7], ['1e3'], ['abc'], [''], [Number.POSITIVE_INFINITY], [null], [{}], ['١٢']])('refuses %s', (input) => {
    expect(plainDecimal(input)).toBeNull();
  });
});
