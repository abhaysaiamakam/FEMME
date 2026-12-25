import { Rational, RationalError } from './rational.js';
import { UNIT_BY_CODE, type ResolvedUnit, type UnitStatus, UNITS } from './unit-registry.js';

export class UnitError extends Error {
  constructor(
    readonly code: 'UNIT_UNKNOWN' | 'UNITS_INCOMPATIBLE' | 'VALUE_INVALID',
    message: string,
  ) {
    super(message);
    this.name = 'UnitError';
  }
}

/** Spellings, normalised once: Unicode compatibility form (the micro sign becomes Greek mu), spaces collapsed, lower case. */
export function normaliseUnitText(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function spellingTable(include: (unit: ResolvedUnit) => readonly string[], allowSingleCharacters: boolean): ReadonlyMap<string, ResolvedUnit | null> {
  const map = new Map<string, ResolvedUnit | null>();
  const add = (spelling: string, unit: ResolvedUnit) => {
    const key = normaliseUnitText(spelling);
    // a single character is too ambiguous to recognise on its own in another case (an `l`, a `G`): only the exact code or a kind-scoped field accepts it
    if (!allowSingleCharacters && key.length === 1) return;
    const existing = map.get(key);
    // a spelling that two units claim would be ambiguous: it resolves to nothing rather than to a guess
    map.set(key, existing === undefined || existing === unit ? unit : null);
  };
  for (const unit of UNIT_BY_CODE.values()) {
    add(unit.code, unit);
    for (const spelling of include(unit)) add(spelling, unit);
  }
  return map;
}
/** Spellings that are safe anywhere. */
const ALIASES = spellingTable((unit) => unit.aliases, false);
/** Safe anywhere plus the short spellings that need the field's quantity kind. */
const SCOPED_ALIASES = spellingTable((unit) => [...unit.aliases, ...unit.scopedAliases], true);

export interface UnitResolution {
  status: UnitStatus;
  unit: ResolvedUnit | null;
}

/**
 * What a piece of unit text stands for (optionally inside a field of one quantity kind, which also admits the short
 * spellings that are ambiguous on their own and refuses a unit of any other kind): `EXACT` when it is the UCUM code itself, `NORMALISED` when it is a known
 * spelling (`°C`, `lbs`, `µg`), `UNMAPPED` otherwise (the text is kept as supplied by the caller; nothing is guessed).
 * An empty or oversized text is never a unit.
 */
export function resolveUnit(text: unknown, options: { kind?: string } = {}): UnitResolution {
  if (typeof text !== 'string' || text.length === 0 || text.length > 64) return { status: 'UNMAPPED', unit: null };
  const wanted = options.kind;
  const accept = (unit: ResolvedUnit | null | undefined, status: UnitStatus): UnitResolution =>
    unit && (wanted === undefined || unit.kind === wanted) ? { status, unit } : { status: 'UNMAPPED', unit: null };
  const direct = UNIT_BY_CODE.get(text);
  if (direct) return accept(direct, 'EXACT');
  // a short, ambiguous spelling counts only inside a field of the matching kind
  const found = (wanted === undefined ? ALIASES : SCOPED_ALIASES).get(normaliseUnitText(text));
  return accept(found, 'NORMALISED');
}

const requireUnit = (code: string): ResolvedUnit => {
  const unit = UNIT_BY_CODE.get(code);
  if (!unit) throw new UnitError('UNIT_UNKNOWN', 'Unknown unit code');
  return unit;
};

/** Exact conversion between two units of the same kind; refuses anything else. */
export function convertExact(value: Rational, fromCode: string, toCode: string): Rational {
  const from = requireUnit(fromCode);
  const to = requireUnit(toCode);
  if (from.kind !== to.kind) throw new UnitError('UNITS_INCOMPATIBLE', 'These units measure different things and cannot be converted');
  if (from.code === to.code) return value;
  const base = value.mul(from.factorRatio).add(from.offsetRatio);
  return base.sub(to.offsetRatio).div(to.factorRatio);
}

/** The same, from and to decimal text; rounding happens once, here, by the stated rule (half away from zero). */
export function convertDecimal(value: string, fromCode: string, toCode: string, places: number): string {
  let parsed: Rational;
  try {
    parsed = Rational.parseDecimal(value);
  } catch (error) {
    if (error instanceof RationalError) throw new UnitError('VALUE_INVALID', 'The value is not a plain decimal number');
    throw error;
  }
  return convertExact(parsed, fromCode, toCode).toDecimal(places);
}

/** Feet and inches for a length in inches: whole feet and the remaining inches rounded to `places` (carrying into the foot). */
export function splitFeetInches(totalInches: Rational, places = 1): { feet: number; inches: string; negative: boolean } {
  const negative = totalInches.sign() < 0;
  const magnitude = negative ? totalInches.neg() : totalInches;
  const twelve = Rational.of(12n);
  let feet = magnitude.div(twelve).numerator / magnitude.div(twelve).denominator;
  const inches = magnitude.sub(Rational.of(feet).mul(twelve));
  let text = inches.toDecimal(places);
  if (Rational.parseDecimal(text).compare(twelve) >= 0) {
    feet += 1n;
    text = Rational.ZERO.toDecimal(places);
  }
  return { feet: Number(feet), inches: text, negative: negative && (feet !== 0n || Rational.parseDecimal(text).sign() !== 0) };
}

export const REGISTERED_UNIT_CODES: readonly string[] = UNITS.map((unit) => unit.code);

/** The two spelling tables as plain rows (spelling already normalised; `code` is null for a spelling two units claim). Used to keep the migration backfill in step with this module. */
export function spellingRows(scoped: boolean): Array<{ spelling: string; code: string | null }> {
  return [...(scoped ? SCOPED_ALIASES : ALIASES).entries()].map(([spelling, unit]) => ({ spelling, code: unit ? unit.code : null }));
}
