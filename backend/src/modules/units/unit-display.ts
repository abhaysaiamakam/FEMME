import { Rational } from './rational.js';
import { UNIT_BY_CODE, UNIT_REGISTRY_VERSION, PREFERENCE_UNITS } from './unit-registry.js';
import { convertExact, splitFeetInches } from './unit-conversion.js';

/** Her stored unit preferences (M1.5 enums), or null for "no preference". */
export interface UnitPreferences {
  weightUnit: keyof typeof PREFERENCE_UNITS.weight | null;
  heightUnit: keyof typeof PREFERENCE_UNITS.height | null;
  temperatureUnit: keyof typeof PREFERENCE_UNITS.temperature | null;
  glucoseUnit: keyof typeof PREFERENCE_UNITS.glucose | null;
}

export const NO_UNIT_PREFERENCES: UnitPreferences = { weightUnit: null, heightUnit: null, temperatureUnit: null, glucoseUnit: null };

/** The additive `display` block (M2.3, D4): the same value in her preferred unit. The raw value and unit are always present beside it. */
export interface UnitDisplay {
  value: string;
  unit: string;
  unitCode: string;
  decimals: number;
  rounding: 'HALF_AWAY_FROM_ZERO';
  converted: boolean;
  /** Only for a height shown in feet and inches. */
  feetAndInches?: { feet: number; inches: string };
  registryVersion: number;
}

/** The preference that applies to a quantity kind, as a registry code (and whether it is the feet-and-inches choice). */
function preferredCode(kind: string, preferences: UnitPreferences): { code: string; feetInches: boolean } | null {
  switch (kind) {
    case 'MASS': return preferences.weightUnit ? { code: PREFERENCE_UNITS.weight[preferences.weightUnit], feetInches: false } : null;
    case 'LENGTH': return preferences.heightUnit ? { code: PREFERENCE_UNITS.height[preferences.heightUnit], feetInches: preferences.heightUnit === 'FT_IN' } : null;
    case 'TEMPERATURE': return preferences.temperatureUnit ? { code: PREFERENCE_UNITS.temperature[preferences.temperatureUnit], feetInches: false } : null;
    case 'GLUCOSE_CONCENTRATION': return preferences.glucoseUnit ? { code: PREFERENCE_UNITS.glucose[preferences.glucoseUnit], feetInches: false } : null;
    default: return null;
  }
}

/**
 * Converts a stored value to her preferred unit, exactly, rounding once at the end. Returns null (no block) when there is
 * no preference for that kind, the stored unit is not in the registry, or the value is not a plain decimal. A reading is
 * never altered: this is a view.
 */
export function buildUnitDisplay(value: string, unitCode: string | null, preferences: UnitPreferences): UnitDisplay | null {
  if (unitCode === null) return null;
  const from = UNIT_BY_CODE.get(unitCode);
  if (!from) return null;
  const wanted = preferredCode(from.kind, preferences);
  const target = wanted ? UNIT_BY_CODE.get(wanted.code) : undefined;
  if (!wanted || !target) return null;
  let parsed: Rational;
  try {
    parsed = Rational.parseDecimal(value);
  } catch {
    return null;
  }
  const converted = convertExact(parsed, from.code, target.code);
  const decimals = target.displayDecimals;
  const display: UnitDisplay = {
    value: converted.toDecimal(decimals),
    unit: target.display,
    unitCode: target.code,
    decimals,
    rounding: 'HALF_AWAY_FROM_ZERO',
    converted: from.code !== target.code,
    registryVersion: UNIT_REGISTRY_VERSION,
  };
  if (wanted.feetInches) {
    const parts = splitFeetInches(converted, 1);
    display.feetAndInches = { feet: parts.feet, inches: parts.inches };
  }
  return display;
}
