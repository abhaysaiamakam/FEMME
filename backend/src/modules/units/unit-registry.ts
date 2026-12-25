import { Rational } from './rational.js';

/**
 * The unit registry (M2.3 stage A, HDF-031, HDF-017, HDF-029; DD-022a, ADR-064). One authoritative, versioned list.
 *
 * - Codes are **UCUM** (case-sensitive). `display` is how a person reads the unit; `aliases` are the spellings people
 *   and older records use (matched after Unicode normalisation, case-insensitively).
 * - A convertible unit states its **exact** relation to the base unit of its quantity kind:
 *   `base = value * factor + offset`, both exact ratios, each with a cited source. A unit that cannot convert (a count,
 *   an arbitrary unit, pH) is the only member of its own kind, so a conversion to anything else is refused.
 * - There is no analyte-specific laboratory conversion here except glucose, a physical molar-mass factor, because the
 *   platform already stores glucose in both units. Every other analyte waits for M5.5 and its own cited factor.
 * - Nothing here is a clinical range, threshold or judgement.
 */
/** 2 (2026-12-07, HDF-029): the year `a` added so an age is a duration with a unit; nothing else changed. */
export const UNIT_REGISTRY_VERSION = 2;

export type UnitStatus = 'EXACT' | 'NORMALISED' | 'UNMAPPED';

export interface UnitDefinition {
  /** UCUM code, case-sensitive. */
  code: string;
  display: string;
  kind: string;
  /** Spellings accepted for this unit besides its code (compared after normalisation, ignoring case). */
  aliases: readonly string[];
  /**
   * Short spellings that are ambiguous on their own (a bare `l`, or a foot or inch mark) and are accepted only when the
   * field says which kind of quantity it holds (owner decision at the M2.3 stage A gate).
   */
  scopedAliases: readonly string[];
  /** `base = value * factor + offset`; a ratio of decimals such as `5/9`. */
  factor: string;
  offset: string;
  /** Decimal places a display of this unit uses (formatting only, never stored). */
  displayDecimals: number;
  /** Where the exact relation comes from. */
  source: string;
  /** The registry version in which the unit first appeared. */
  since: number;
}

const DEFINITION = 'Exact by definition';
const unit = (
  code: string, display: string, kind: string, aliases: readonly string[], factor: string, displayDecimals: number, source: string, offset = '0', scopedAliases: readonly string[] = [],
): UnitDefinition => ({ code, display, kind, aliases, scopedAliases, factor, offset, displayDecimals, source, since: 1 });

/** The base unit of each convertible kind is the one with factor 1. */
export const UNITS: readonly UnitDefinition[] = [
  // mass (base: gram)
  unit('g', 'g', 'MASS', ['gram', 'grams', 'gm'], '1', 1, 'UCUM base unit'),
  unit('kg', 'kg', 'MASS', ['kilogram', 'kilograms', 'kgs'], '1000', 2, 'UCUM: kilo = 1000'),
  unit('mg', 'mg', 'MASS', ['milligram', 'milligrams'], '1/1000', 0, 'UCUM: milli = 1/1000'),
  unit('ug', 'µg', 'MASS', ['µg', 'μg', 'mcg', 'microgram', 'micrograms'], '1/1000000', 0, 'UCUM: micro = 1/1000000; the code is `ug`'),
  unit('[lb_av]', 'lb', 'MASS', ['lb', 'lbs', 'pound', 'pounds'], '453.59237', 1, `${DEFINITION}: the international avoirdupois pound is 0.45359237 kg (1959 agreement)`),
  // length (base: metre)
  unit('m', 'm', 'LENGTH', ['metre', 'metres', 'meter', 'meters'], '1', 2, 'UCUM base unit'),
  unit('cm', 'cm', 'LENGTH', ['centimetre', 'centimetres', 'centimeter', 'centimeters'], '1/100', 1, 'UCUM: centi = 1/100'),
  unit('mm', 'mm', 'LENGTH', ['millimetre', 'millimetres', 'millimeter', 'millimeters'], '1/1000', 0, 'UCUM: milli = 1/1000'),
  unit('[in_i]', 'in', 'LENGTH', ['in', 'inch', 'inches'], '0.0254', 1, `${DEFINITION}: the international inch is 0.0254 m (1959 agreement)`, '0', ['"']),
  unit('[ft_i]', 'ft', 'LENGTH', ['ft', 'foot', 'feet'], '0.3048', 2, `${DEFINITION}: the international foot is 12 inches, 0.3048 m (1959 agreement)`, '0', ["'"]),
  // temperature (base: degree Celsius)
  unit('Cel', '°C', 'TEMPERATURE', ['°C', '℃', 'celsius', 'degc', 'deg c', 'degrees celsius'], '1', 1, 'UCUM base unit of this kind'),
  unit('[degF]', '°F', 'TEMPERATURE', ['°F', '℉', 'fahrenheit', 'degf', 'deg f', 'degrees fahrenheit'], '5/9', 1, 'Exact: C = (F - 32) x 5/9, so base = F x 5/9 - 160/9', '-160/9'),
  // pressure (no conversion defined)
  unit('mm[Hg]', 'mmHg', 'PRESSURE', ['mmhg', 'mm hg', 'mm[hg]'], '1', 0, 'UCUM; the only pressure unit the platform records'),
  // glucose concentration (base: mmol/L)
  unit('mmol/L', 'mmol/L', 'GLUCOSE_CONCENTRATION', ['mmol/l', 'mmoll', 'mmol per l'], '1', 1, 'UCUM base unit of this kind'),
  unit('mg/dL', 'mg/dL', 'GLUCOSE_CONCENTRATION', ['mg/dl', 'mgdl', 'mg per dl'], '10000/180156', 0, 'Physical: glucose molar mass 180.156 g/mol, so 1 mmol/L = 18.0156 mg/dL and 1 mg/dL = 1/18.0156 mmol/L. Applies to glucose only'),
  // rate (no conversion defined)
  unit('/min', 'bpm', 'RATE_PER_MINUTE', ['bpm', 'beats per minute', 'beats/min', '/min', 'per min'], '1', 0, 'UCUM; heart rate is recorded as events per minute'),
  // time (base: second)
  unit('s', 's', 'TIME', ['sec', 'secs', 'second', 'seconds'], '1', 0, 'UCUM base unit'),
  unit('min', 'min', 'TIME', ['mins', 'minute', 'minutes'], '60', 0, 'UCUM: minute = 60 s'),
  unit('h', 'h', 'TIME', ['hr', 'hrs', 'hour', 'hours'], '3600', 1, 'UCUM: hour = 60 min'),
  unit('d', 'd', 'TIME', ['day', 'days'], '86400', 1, 'UCUM: day = 24 h'),
  unit('wk', 'wk', 'TIME', ['week', 'weeks', 'wks'], '604800', 1, 'UCUM: week = 7 d'),
  { ...unit('a', 'years', 'TIME', ['year', 'years', 'yr', 'yrs'], '31557600', 1, 'UCUM: the year `a` is the mean Julian year of 365.25 d'), since: 2 },
  // volume (base: litre)
  unit('L', 'L', 'VOLUME', ['litre', 'litres', 'liter', 'liters'], '1', 2, 'UCUM base unit of this kind', '0', ['l']),
  unit('mL', 'mL', 'VOLUME', ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'], '1/1000', 0, 'UCUM: milli = 1/1000'),
  unit('[foz_us]', 'fl oz', 'VOLUME', ['fl oz', 'floz', 'fl. oz.', 'fluid ounce', 'fluid ounces', 'us fl oz'], '0.0295735295625', 1, `${DEFINITION}: the US fluid ounce is 1/128 US gallon, 29.5735295625 mL (the US gallon is exactly 3.785411784 L)`),
  // dimensionless (base: the number one)
  unit('1', '1', 'DIMENSIONLESS', ['ratio', 'unitless', 'dimensionless'], '1', 2, 'UCUM: the number one'),
  unit('%', '%', 'DIMENSIONLESS', ['percent', 'per cent', 'pct'], '1/100', 1, 'UCUM: percent = 1/100'),
  // arbitrary or non-convertible units, each alone in its kind
  unit('[pH]', 'pH', 'PH', ['ph'], '1', 1, 'UCUM; a logarithmic scale, never converted'),
  unit('[IU]', 'IU', 'INTERNATIONAL_UNIT', ['iu', 'i.u.', 'international unit', 'international units'], '1', 0, 'UCUM arbitrary unit; never converted'),
  unit('[arb\'U]', 'unit (arbitrary)', 'ARBITRARY_UNIT', ['unit', 'units'], '1', 0, 'UCUM generic arbitrary unit (not the enzyme unit U); never converted'),
  unit('{tablet}', 'tablet', 'COUNT_TABLET', ['tablet', 'tablets', 'tab', 'tabs'], '1', 0, 'UCUM annotation; a count of tablets'),
  unit('{capsule}', 'capsule', 'COUNT_CAPSULE', ['capsule', 'capsules', 'cap', 'caps'], '1', 0, 'UCUM annotation; a count of capsules'),
  unit('{puff}', 'puff', 'COUNT_PUFF', ['puff', 'puffs'], '1', 0, 'UCUM annotation; a count of puffs'),
  unit('{drop}', 'drop', 'COUNT_DROP', ['drop', 'drops'], '1', 0, 'UCUM annotation; a count of drops'),
  unit('{patch}', 'patch', 'COUNT_PATCH', ['patch', 'patches'], '1', 0, 'UCUM annotation; a count of patches'),
  unit('{step}', 'steps', 'COUNT_STEP', ['step', 'steps'], '1', 0, 'UCUM annotation; a count of steps'),
  unit('{score}', 'score', 'SCORE', ['score', 'points'], '1', 0, 'UCUM annotation; a rating on a scale defined by the field that uses it'),
];

/** The stored unit preferences (M1.5 enums) and the registry unit each stands for. */
export const PREFERENCE_UNITS = {
  weight: { KG: 'kg', LB: '[lb_av]' },
  height: { CM: 'cm', FT_IN: '[in_i]' },
  temperature: { CELSIUS: 'Cel', FAHRENHEIT: '[degF]' },
  glucose: { MG_DL: 'mg/dL', MMOL_L: 'mmol/L' },
} as const;

export interface ResolvedUnit extends UnitDefinition {
  factorRatio: Rational;
  offsetRatio: Rational;
}

const resolved: ResolvedUnit[] = UNITS.map((definition) => ({
  ...definition,
  factorRatio: Rational.parse(definition.factor),
  offsetRatio: Rational.parse(definition.offset),
}));
export const UNIT_BY_CODE: ReadonlyMap<string, ResolvedUnit> = new Map(resolved.map((item) => [item.code, item]));

export const getUnit = (code: string): ResolvedUnit | undefined => UNIT_BY_CODE.get(code);
export const unitsOfKind = (kind: string): ResolvedUnit[] => resolved.filter((item) => item.kind === kind);
export const UNIT_KINDS: readonly string[] = [...new Set(UNITS.map((item) => item.kind))];
