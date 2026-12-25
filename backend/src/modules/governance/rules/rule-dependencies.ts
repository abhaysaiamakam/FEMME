/**
 * The rules the backend's own modules pin by `key@version` (GOV-034). Empty:
 * no rule is approved and no module consumes one yet (the registry ships empty,
 * plan D10). M3.4 and M7.x add entries here, each backed by an approved version.
 */
export interface RuleDependency {
  readonly module: string;
  readonly key: string;
  readonly version: number;
}

export const RULE_DEPENDENCIES: readonly RuleDependency[] = [];
