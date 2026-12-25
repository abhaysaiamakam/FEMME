import { describe, expect, it } from 'vitest';

import { Rational, RationalError } from '../rational.js';

describe('exact rational arithmetic (M2.3, HDF-031)', () => {
  it('keeps every value in lowest terms with a positive denominator', () => {
    expect(Rational.of(6n, 4n).toFraction()).toBe('3/2');
    expect(Rational.of(-6n, -4n).toFraction()).toBe('3/2');
    expect(Rational.of(6n, -4n).toFraction()).toBe('-3/2');
    expect(Rational.of(0n, -7n).toFraction()).toBe('0/1');
  });

  it('parses plain decimals and ratios of decimals exactly', () => {
    expect(Rational.parseDecimal('0.1').toFraction()).toBe('1/10');
    expect(Rational.parseDecimal('-12.345').toFraction()).toBe('-2469/200');
    expect(Rational.parseDecimal('+7').toFraction()).toBe('7/1');
    expect(Rational.parse('5/9').toFraction()).toBe('5/9');
    expect(Rational.parse('10000/180156').toFraction()).toBe('2500/45039');
    expect(Rational.parse('1/18.0156').toFraction()).toBe('2500/45039');
  });

  it.each(['', ' 1', '1 ', '1e3', '1E3', '0x10', 'NaN', 'Infinity', '-Infinity', '1,5', '.5', '5.', '--1', '1.2.3', '١٢٣', '1_000', '1/0', '1/2/3', 'a/b', '9'.repeat(41), `1.${'9'.repeat(41)}`])('refuses %j', (text) => {
    expect(() => Rational.parse(text)).toThrow(RationalError);
  });

  it('refuses non-text', () => {
    for (const value of [null, undefined, 5, {}, []]) expect(() => Rational.parseDecimal(value as never)).toThrow(RationalError);
  });

  it('adds, subtracts, multiplies and divides exactly, with no loss', () => {
    const third = Rational.of(1n, 3n);
    expect(third.add(third).add(third).equals(Rational.ONE)).toBe(true);
    expect(Rational.parseDecimal('0.1').add(Rational.parseDecimal('0.2')).equals(Rational.parseDecimal('0.3'))).toBe(true);
    expect(third.mul(Rational.of(3n)).equals(Rational.ONE)).toBe(true);
    expect(Rational.ONE.div(third).toFraction()).toBe('3/1');
    expect(third.sub(third).isZero()).toBe(true);
    expect(() => Rational.ONE.div(Rational.ZERO)).toThrow(RationalError);
    expect(() => Rational.of(1n, 0n)).toThrow(RationalError);
  });

  it('compares and signs correctly', () => {
    expect(Rational.of(1n, 3n).compare(Rational.of(2n, 6n))).toBe(0);
    expect(Rational.of(1n, 3n).compare(Rational.of(1n, 2n))).toBe(-1);
    expect(Rational.of(-1n, 3n).compare(Rational.of(-1n, 2n))).toBe(1);
    expect([Rational.of(-2n).sign(), Rational.ZERO.sign(), Rational.of(2n).sign()]).toEqual([-1, 0, 1]);
  });

  describe('rounding to decimals, half away from zero, never negative zero', () => {
    it.each([
      ['0.5', 0, '1'], ['-0.5', 0, '-1'], ['1.5', 0, '2'], ['2.5', 0, '3'], ['0.4999999', 0, '0'], ['-0.4999999', 0, '0'],
      ['1.005', 2, '1.01'], ['-1.005', 2, '-1.01'], ['1.0049', 2, '1.00'], ['0.0005', 3, '0.001'], ['0.00049', 3, '0.000'],
      ['99.995', 2, '100.00'], ['-0.001', 2, '0.00'], ['123.456789', 4, '123.4568'], ['7', 3, '7.000'], ['0', 2, '0.00'],
    ] as const)('rounds %s to %i places as %s', (input, places, expected) => {
      expect(Rational.parseDecimal(input).toDecimal(places)).toBe(expected);
    });

    it('rounds a repeating value correctly', () => {
      expect(Rational.of(1n, 3n).toDecimal(6)).toBe('0.333333');
      expect(Rational.of(2n, 3n).toDecimal(6)).toBe('0.666667');
      expect(Rational.of(-2n, 3n).toDecimal(2)).toBe('-0.67');
    });

    it('refuses an unsupported number of places', () => {
      for (const places of [-1, 1.5, 41, Number.NaN]) expect(() => Rational.ONE.toDecimal(places)).toThrow(RationalError);
    });
  });

  it('handles very large and very small values without overflow or loss', () => {
    const big = Rational.parseDecimal('9'.repeat(40));
    expect(big.mul(big).div(big).equals(big)).toBe(true);
    const tiny = Rational.parseDecimal(`0.${'0'.repeat(39)}1`);
    expect(tiny.mul(Rational.parseDecimal('1000000000000000000000000000000000000000')).toFraction()).toBe('1/10');      // 1e-40 x 1e39
    expect(tiny.toDecimal(40)).toBe(`0.${'0'.repeat(39)}1`);
  });
});
