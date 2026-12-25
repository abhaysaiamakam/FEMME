import { Rational } from '../units/rational.js';
import { convertExact } from '../units/unit-conversion.js';
import { UNIT_BY_CODE, unitsOfKind } from '../units/unit-registry.js';
import type { ObservationFlag, Quantity } from './dataset.types.js';

/**
 * Units to one canonical unit per kind of quantity (M11.1 plan D7, CXI-021).
 *
 * The canonical unit of a kind is its registry base unit (factor 1, offset 0); a kind with one member is its own. The
 * arithmetic is exact (`Rational`, no floating point); the only rounding is one final rounding to `CANONICAL_PLACES`
 * places, half away from zero, and a value that rounding would turn into zero is **not** converted (it is kept as it was
 * and flagged), so nothing is forced or lost. The original value and unit always stay beside the canonical one.
 *
 * What the stored reading says is what is used: a unit text the registry did not read (`unitCode` null) is flagged
 * UNIT_UNKNOWN, never guessed from its spelling here. A kind tied to one substance or without a fixed size is converted
 * only where the field says it is that substance: glucose only in a glucose measurement or a glucose laboratory test,
 * and international and arbitrary units never, as in the laboratory history (M5.5 D6).
 */
export const CANONICAL_PLACES = 18;

/** International and arbitrary units have no fixed size: never converted anywhere. */
const NEVER_CONVERTED = new Set(['INTERNATIONAL_UNIT', 'ARBITRARY_UNIT']);

export type QuantityContext =
  /** The field holds one kind of quantity and says so (a typed measurement). */
  | { type: 'KIND'; kind: string }
  /** A glucose reading: the glucose kind is allowed. */
  | { type: 'GLUCOSE' }
  /** A laboratory result: glucose is allowed only for the two glucose tests, never inferred from the unit. */
  | { type: 'LABORATORY'; glucoseTest: boolean }
  /** No stated kind. */
  | { type: 'ANY' };

const baseUnitOf = (kind: string): string | null => unitsOfKind(kind).find((unit) => unit.factorRatio.equals(Rational.ONE) && unit.offsetRatio.isZero())?.code ?? null;

/** A JSON number or numeric text as a plain decimal text, or null when it is not a finite number. */
export function plainDecimal(value: unknown): string | null {
  if (typeof value === 'string') return /^-?\d{1,28}(\.\d{1,28})?$/.test(value) ? trimZeros(value) : null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  // the database holds at most 14 digits and 6 decimals, which a double carries exactly; never an exponent
  const text = trimZeros(value.toFixed(6));
  // a number finer than six decimals would be silently rounded: it is not a stored value, so it is refused
  return Number(text) === value ? text : null;
}

function trimZeros(text: string): string {
  const trimmed = text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

export interface NormalisedQuantity {
  quantity: Quantity | null;
  flags: ObservationFlag[];
}

function refusal(value: string, unit: string | null, flag: ObservationFlag): NormalisedQuantity {
  return { quantity: { original: { value, unit }, canonical: null }, flags: [flag] };
}

/** The longest unit text kept: a unit is a few characters, and nothing longer belongs beside a value. */
const MAX_UNIT_TEXT = 32;

const unitTextOf = (text: unknown): string | null => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_UNIT_TEXT) || null : null);

/**
 * A stored value and the registry reading of its unit (`unitCode`). `unitText` is the unit as she or the document wrote
 * it: it is kept beside the original value, and is **never** read to decide anything. No value means no quantity. A value
 * without a read unit is kept, with its unit text, and flagged UNIT_UNKNOWN.
 */
export function normaliseQuantity(rawValue: unknown, unitCode: string | null | undefined, context: QuantityContext, unitText?: unknown): NormalisedQuantity {
  if (rawValue === null || rawValue === undefined) return { quantity: null, flags: [] };
  const value = plainDecimal(rawValue);
  if (value === null) return { quantity: null, flags: [] };
  const written = unitTextOf(unitText);
  if (unitCode === null || unitCode === undefined || unitCode === '') return refusal(value, written, 'UNIT_UNKNOWN');
  const unit = UNIT_BY_CODE.get(unitCode);
  // a code the registry does not hold is a stored value this layer cannot vouch for
  if (!unit) return refusal(value, written ?? unitCode, 'UNIT_UNKNOWN');

  const asWritten = written ?? unit.code;

  if (NEVER_CONVERTED.has(unit.kind)) return refusal(value, asWritten, 'UNIT_NOT_CONVERTIBLE');
  if (context.type === 'KIND' && context.kind !== unit.kind) return refusal(value, asWritten, 'UNIT_NOT_CONVERTIBLE');
  if (unit.kind === 'GLUCOSE_CONCENTRATION') {
    const glucoseField = context.type === 'GLUCOSE' || (context.type === 'KIND' && context.kind === 'GLUCOSE_CONCENTRATION') || (context.type === 'LABORATORY' && context.glucoseTest);
    if (!glucoseField) return refusal(value, asWritten, 'UNIT_NOT_CONVERTIBLE');
  }

  const base = baseUnitOf(unit.kind);
  if (base === null) return refusal(value, asWritten, 'UNIT_NOT_CONVERTIBLE');
  const exact = convertExact(Rational.parseDecimal(value), unit.code, base);
  const canonical = trimZeros(exact.toDecimal(CANONICAL_PLACES));
  // rounding must never erase a value or invent one
  if (canonical === '0' && !Rational.parseDecimal(value).isZero()) return refusal(value, asWritten, 'UNIT_NOT_CONVERTIBLE');
  return { quantity: { original: { value, unit: asWritten }, canonical: { value: canonical, unit: base } }, flags: [] };
}
