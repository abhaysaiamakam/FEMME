import type { PermissionScope } from '../access-control/constants/permission-scopes.js';

/**
 * The five things two periods can be set beside each other on (M11.4, plan §4.5, D6). Each has one versioned definition,
 * used for both sides. Values only: no average, rate, difference, direction or significance.
 */
export const METRICS = ['cycle-length', 'period-length', 'symptom-days', 'sleep-duration', 'measurement'] as const;
export type Metric = (typeof METRICS)[number];

export interface MetricDefinition {
  version: number;
  scope: PermissionScope;
  /** Null where the unit is chosen: a measurement's. */
  unit: 'days' | 'minutes' | null;
  means: string;
}

export const METRIC_DEFINITIONS: Readonly<Record<Metric, MetricDefinition>> = {
  'cycle-length': { version: 1, scope: 'REPRODUCTIVE_HEALTH', unit: 'days', means: 'RECORDED_START_TO_NEXT_RECORDED_START' },
  'period-length': { version: 1, scope: 'REPRODUCTIVE_HEALTH', unit: 'days', means: 'START_TO_RECORDED_END_BOTH_INCLUDED' },
  'symptom-days': { version: 1, scope: 'SYMPTOMS', unit: 'days', means: 'DISTINCT_CALENDAR_DAYS_WITH_THE_RECORDED_SYMPTOM' },
  'sleep-duration': { version: 1, scope: 'LIFESTYLE', unit: 'minutes', means: 'EACH_RECORDED_ENTRY_DURATION' },
  measurement: { version: 1, scope: 'MEASUREMENTS', unit: null, means: 'EACH_RECORDED_VALUE_CONVERTED_EXACTLY' },
};

/** The boundary rules both sides of a comparison follow. */
export const BOUNDARIES = ['FIRST_AND_LAST_DAY_INCLUDED', 'AN_EXACT_TIME_BELONGS_TO_ITS_DAY_IN_THE_CAPTURED_ZONE_ELSE_HERS_ELSE_UTC', 'A_DATE_THAT_IS_NOT_ONE_DAY_IS_LEFT_OUT'] as const;
export const DOES_NOT_SHOW = ['NOT_A_TREND_OR_DIRECTION', 'NOT_A_CAUSE', 'NOT_BETTER_OR_WORSE', 'ONLY_WHAT_SHE_RECORDED'] as const;

/** Three years and a day: a side longer than this is refused. */
export const MAX_RANGE_DAYS = 1097;
