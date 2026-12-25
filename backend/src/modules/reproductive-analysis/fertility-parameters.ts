import { UnrecoverableError } from 'bullmq';

import type { JsonValue } from '../findings/analysis-definition.js';

/** The rule that carries the fertility methods' numbers (a registry rule of kind CALCULATION_METHOD). */
export const FERTILITY_RULE_KEY = 'fertility-method-parameters';

/**
 * Every parameter the service requires, by name. There are no defaults here or anywhere: the numbers belong to an
 * approved, reviewed rule (GOV-030). This only checks that a rule's `parameters` object has each one as a number, so a
 * malformed rule is refused with a clear message before anything is sent; the service checks their ranges.
 */
export const FERTILITY_PARAMETER_NAMES = [
  'luteal_phase_days',
  'luteal_phase_spread_days',
  'fertile_days_before_ovulation',
  'fertile_days_after_ovulation',
  'bbt_baseline_days',
  'bbt_min_rise_celsius',
  'bbt_sustained_days',
  'bbt_ovulation_offset_days',
  'bbt_offset_spread_days',
  'bbt_min_readings_per_cycle',
  'lh_ovulation_offset_days',
  'lh_offset_spread_days',
  'max_interval_range_days_for_calendar',
] as const;

export class FertilityRuleParametersError extends UnrecoverableError {
  constructor(reason: string) {
    super(`FERTILITY_RULE_PARAMETERS_INVALID: ${reason}`);
  }
}

export type FertilityParameterSet = Record<(typeof FERTILITY_PARAMETER_NAMES)[number], number>;

/** The parameters of an approved rule, exactly the agreed names and nothing else. */
export function parseFertilityParameters(value: JsonValue | undefined): FertilityParameterSet {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new FertilityRuleParametersError('the rule has no parameter object');
  const known = new Set<string>(FERTILITY_PARAMETER_NAMES);
  const extra = Object.keys(value).filter((name) => !known.has(name));
  if (extra.length > 0) throw new FertilityRuleParametersError('the rule has parameters this analysis does not use');
  const parsed: Partial<FertilityParameterSet> = {};
  for (const name of FERTILITY_PARAMETER_NAMES) {
    const entry = (value as Record<string, JsonValue>)[name];
    if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new FertilityRuleParametersError(`parameter ${name} is missing or not a number`);
    parsed[name] = entry;
  }
  return parsed as FertilityParameterSet;
}
