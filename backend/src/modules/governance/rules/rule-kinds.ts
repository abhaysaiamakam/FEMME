/**
 * Governed rule kinds (M3.3, plan D2): the four names of GOV-030.
 *
 * The registry stores rules; it defines none. Per-kind parameter schemas arrive
 * with the milestones that author real rules (M3.4, M7.x) after clinical
 * review (DD-047). Until then `parameters` is opaque and size-limited.
 */
export const RULE_REGISTRY_VERSION = 'v1';

export const RULE_KINDS = {
  THRESHOLD: { title: 'Threshold' },
  CALCULATION_METHOD: { title: 'Calculation method' },
  RELATIONSHIP: { title: 'Relationship' },
  SAFETY_RULE: { title: 'Safety rule' },
} as const;

export type RuleKindKey = keyof typeof RULE_KINDS;
export const RULE_KIND_KEYS = Object.keys(RULE_KINDS) as RuleKindKey[];

/** Limits applied by the API on top of the database's size check. */
export const PARAMETERS_MAX_DEPTH = 6;
export const PARAMETERS_MAX_BYTES = 16_384;
