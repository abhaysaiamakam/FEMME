/**
 * Exact rational arithmetic on arbitrary-size integers (M2.3 stage A, HDF-031).
 *
 * A conversion between units is a multiplication and an addition of exact ratios; doing it in floating point would
 * make a round trip lose digits and make two machines disagree in the last place. Values arrive as decimal text and
 * leave as decimal text; rounding happens once, at the end, by a stated rule (half away from zero).
 */

const DECIMAL = /^([+-]?)(\d{1,40})(?:\.(\d{1,40}))?$/;
const MAX_PLACES = 40;

const abs = (value: bigint): bigint => (value < 0n ? -value : value);
function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export class RationalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RationalError';
  }
}

export class Rational {
  private constructor(
    readonly numerator: bigint,
    readonly denominator: bigint,
  ) {}

  static of(numerator: bigint, denominator: bigint = 1n): Rational {
    if (denominator === 0n) throw new RationalError('Division by zero');
    const sign = denominator < 0n ? -1n : 1n;
    const divisor = gcd(numerator, denominator) || 1n;
    return new Rational((sign * numerator) / divisor, (sign * denominator) / divisor);
  }

  static readonly ZERO = Rational.of(0n);
  static readonly ONE = Rational.of(1n);

  /** A plain decimal (`-12.345`, at most 40 digits on each side of the point); no exponent, no spaces, no `NaN`. */
  static parseDecimal(text: string): Rational {
    const match = typeof text === 'string' ? DECIMAL.exec(text) : null;
    if (!match) throw new RationalError('Not a plain decimal number');
    const [, sign, whole, fraction = ''] = match;
    const scaled = BigInt(whole + fraction) * (sign === '-' ? -1n : 1n);
    return Rational.of(scaled, 10n ** BigInt(fraction.length));
  }

  /** A decimal, or `decimal/decimal` (used for the exact factors of the registry). */
  static parse(text: string): Rational {
    const parts = typeof text === 'string' ? text.split('/') : [];
    if (parts.length === 1) return Rational.parseDecimal(parts[0]);
    if (parts.length === 2) return Rational.parseDecimal(parts[0]).div(Rational.parseDecimal(parts[1]));
    throw new RationalError('Not a decimal or a ratio of decimals');
  }

  add(other: Rational): Rational {
    return Rational.of(this.numerator * other.denominator + other.numerator * this.denominator, this.denominator * other.denominator);
  }

  sub(other: Rational): Rational {
    return this.add(other.neg());
  }

  mul(other: Rational): Rational {
    return Rational.of(this.numerator * other.numerator, this.denominator * other.denominator);
  }

  div(other: Rational): Rational {
    if (other.numerator === 0n) throw new RationalError('Division by zero');
    return Rational.of(this.numerator * other.denominator, this.denominator * other.numerator);
  }

  neg(): Rational {
    return new Rational(-this.numerator, this.denominator);
  }

  compare(other: Rational): -1 | 0 | 1 {
    const left = this.numerator * other.denominator;
    const right = other.numerator * this.denominator;
    return left < right ? -1 : left > right ? 1 : 0;
  }

  equals(other: Rational): boolean {
    return this.numerator === other.numerator && this.denominator === other.denominator;
  }

  isZero(): boolean {
    return this.numerator === 0n;
  }

  sign(): -1 | 0 | 1 {
    return this.numerator < 0n ? -1 : this.numerator > 0n ? 1 : 0;
  }

  /** `n/d` in lowest terms (the form the independent reference writes). */
  toFraction(): string {
    return `${this.numerator}/${this.denominator}`;
  }

  /** Exactly `places` decimals, rounded half away from zero; never `-0`. */
  toDecimal(places: number): string {
    if (!Number.isInteger(places) || places < 0 || places > MAX_PLACES) throw new RationalError('Unsupported number of decimal places');
    const scale = 10n ** BigInt(places);
    const magnitude = abs(this.numerator) * scale;
    let quotient = magnitude / this.denominator;
    if (2n * (magnitude % this.denominator) >= this.denominator) quotient += 1n;
    const digits = quotient.toString().padStart(places + 1, '0');
    const text = places === 0 ? digits : `${digits.slice(0, digits.length - places)}.${digits.slice(digits.length - places)}`;
    return this.numerator < 0n && quotient !== 0n ? `-${text}` : text;
  }
}
