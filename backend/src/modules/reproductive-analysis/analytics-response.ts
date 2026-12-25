import { sha256 } from './intelligence-client.js';
import type { VariabilityRuleParameters } from './analytics-request.js';
import {
  IntelligenceResponseError, MAX_LIST, calendarDate, codes, fail, isObject, numberIn, oneOf, optionalNumber,
} from './validation-helpers.js';

export { IntelligenceResponseError };


export const ANALYTICS_STATUSES = ['GENERATED', 'INSUFFICIENT_DATA'] as const;
export const CYCLE_STATES = ['INCLUDED', 'EXCLUDED', 'MERGED_AS_SAME_PERIOD'] as const;
export const EXCLUSION_REASONS = ['REJECTED_RECORD', 'INVALID_PERIOD_ORDER', 'OVERLAPPING_PERIOD', 'FUTURE_DATED_RECORD', 'DUPLICATE_RECORD'] as const;
export const ANALYTICS_LIMITATIONS = [
  'NO_USABLE_HISTORY', 'TOO_FEW_INTERVALS_FOR_VARIABILITY', 'TOO_FEW_INTERVALS_FOR_TREND', 'TOO_FEW_PERIOD_LENGTHS_FOR_TREND',
  'PERIOD_END_MISSING', 'PROBABLE_UNLOGGED_PERIOD_SET_ASIDE', 'OVERLAPPING_RECORDS_CONSOLIDATED', 'UNVERIFIED_RECORDS_INCLUDED',
] as const;
export const WINDOW_LABELS = ['LAST_6', 'LAST_12', 'LAST_24', 'ALL'] as const;
export const FLAG_STATUSES = ['FLAG_INACTIVE', 'EVALUATED', 'INSUFFICIENT_DATA'] as const;
export const TREND_SERIES = ['CYCLE_LENGTH', 'PERIOD_LENGTH'] as const;
export const TREND_DIRECTIONS = ['LENGTHENING', 'SHORTENING', 'NO_CLEAR_TREND'] as const;
export const PATTERN_KINDS = ['RECURRING_SHORT_CYCLES', 'RECURRING_LONG_CYCLES', 'RECURRING_SPOTTING_TIMING'] as const;
export const PATTERN_STATUSES = ['PRESENT', 'NOT_PRESENT', 'INSUFFICIENT_DATA'] as const;
const SOURCES = ['USER_ENTERED', 'AI_EXTRACTED', 'CLINICIAN_ENTERED', 'DEVICE_IMPORTED', 'SYSTEM_GENERATED'] as const;
const VERIFICATIONS = ['UNVERIFIED', 'USER_CONFIRMED', 'CLINICIAN_CONFIRMED', 'REJECTED'] as const;
const ENGINE_PREFIX = 'reproductive-analytics-engine';

export interface SentAnalytics {
  raw: Buffer;
  analysisDate: string;
  cycleRecordIds: readonly string[];
  observationIds: readonly string[];
  rule: VariabilityRuleParameters | null;
}

export interface ValidatedHistoryRow {
  recordId: string;
  periodStart: string;
  periodEnd: string | null;
  periodLengthDays: number | null;
  state: (typeof CYCLE_STATES)[number];
  exclusionReason: (typeof EXCLUSION_REASONS)[number] | null;
  intervalToNextDays: number | null;
  intervalSetAside: boolean;
  recoveredFromOverlap: boolean;
  linkedObservationCount: number;
}

export interface ValidatedWindow {
  label: (typeof WINDOW_LABELS)[number];
  intervalCount: number;
  medianDays: number | null;
  meanDays: number | null;
  minimumDays: number | null;
  maximumDays: number | null;
  rangeDays: number | null;
  madDays: number | null;
  standardDeviationDays: number | null;
  coefficientOfVariation: number | null;
}

export interface ValidatedTrend {
  series: (typeof TREND_SERIES)[number];
  status: (typeof ANALYTICS_STATUSES)[number];
  direction: (typeof TREND_DIRECTIONS)[number] | null;
  sampleSize: number;
  slopeDaysPerCycle: number | null;
  changeOverWindowDays: number | null;
  earlierMedianDays: number | null;
  laterMedianDays: number | null;
  pValue: number | null;
  alpha: number;
}

export interface ValidatedAnalytics {
  engineVersion: string;
  status: (typeof ANALYTICS_STATUSES)[number];
  history: ValidatedHistoryRow[];
  variability: ValidatedWindow[];
  flag: { status: (typeof FLAG_STATUSES)[number]; exceedsThreshold: boolean | null; windowCycles: number | null; maxRangeDays: number | null; observedRangeDays: number | null };
  trends: ValidatedTrend[];
  dataQuality: Record<string, number | null>;
  limitations: (typeof ANALYTICS_LIMITATIONS)[number][];
}

export interface ValidatedPatterns {
  engineVersion: string;
  status: (typeof ANALYTICS_STATUSES)[number];
  parameters: Record<string, number>;
  results: Array<{
    kind: (typeof PATTERN_KINDS)[number];
    status: (typeof PATTERN_STATUSES)[number];
    occurrences: number;
    cyclesConsidered: number;
    usualRangeLowDays: number | null;
    usualRangeHighDays: number | null;
    cycleDayFrom: number | null;
    cycleDayTo: number | null;
    evidenceRecordIds: string[];
    evidenceObservationIds: string[];
  }>;
  limitations: (typeof ANALYTICS_LIMITATIONS)[number][];
}

function header(response: unknown, sent: SentAnalytics) {
  if (!isObject(response)) return fail('the response is not an object');
  if (response.schema_version !== '1.0') fail('unknown schema version');
  const status = oneOf(response.status, ANALYTICS_STATUSES, 'status');
  if (response.request_sha256 !== sha256(sent.raw)) fail('the service did not analyse the request that was sent');
  if (calendarDate(response.analyzed_on, 'analyzed_on') !== sent.analysisDate) fail('the analysis date is not the one requested');
  const version = response.algorithm_version;
  if (typeof version !== 'string' || !version.startsWith(ENGINE_PREFIX) || version.length > 100) fail('not the analytics engine');
  return { body: response, status, engineVersion: version as string };
}

const integer = (value: unknown, low: number, high: number, label: string): number => {
  const number = numberIn(value, low, high, label);
  if (!Number.isInteger(number)) fail(`${label} is not a whole number`);
  return number;
};
const optionalInteger = (value: unknown, low: number, high: number, label: string): number | null => (value === null || value === undefined ? null : integer(value, low, high, label));
const boolean = (value: unknown, label: string): boolean => (typeof value === 'boolean' ? value : fail(`${label} is not a boolean`));
const list = (value: unknown, max: number, label: string): unknown[] => (Array.isArray(value) && value.length <= max ? value : fail(`${label} is not a bounded list`));

/**
 * Strict validation of the history, variability and trend answer. As for the predictions, what the API returns is
 * rebuilt from validated fields only: the answer must be the answer to this request (hash of the exact bytes, date),
 * every record cited must have been sent, every code known, every number in range, the flag consistent with whether a
 * rule was sent, and a trend direction consistent with its own p-value.
 */
export function validateAnalyticsResponse(response: unknown, sent: SentAnalytics): ValidatedAnalytics {
  const { body, status, engineVersion } = header(response, sent);
  // How many times each identifier was sent: the database cannot send one twice, but the contract tolerates it (the
  // service reports each occurrence), so a row may cite an identifier only as often as it was sent.
  const remaining = new Map<string, number>();
  for (const id of sent.cycleRecordIds) remaining.set(id, (remaining.get(id) ?? 0) + 1);

  const history = list(body.history, sent.cycleRecordIds.length, 'history').map((raw): ValidatedHistoryRow => {
    if (!isObject(raw)) return fail('a history row is not an object');
    const recordId = raw.record_id;
    if (typeof recordId !== 'string' || (remaining.get(recordId) ?? 0) === 0) fail('a history row cites a record that was not sent, or more often than it was sent');
    remaining.set(recordId as string, (remaining.get(recordId as string) ?? 0) - 1);
    const state = oneOf(raw.state, CYCLE_STATES, 'state');
    const reason = raw.exclusion_reason === null || raw.exclusion_reason === undefined ? null : oneOf(raw.exclusion_reason, EXCLUSION_REASONS, 'exclusion_reason');
    if ((state === 'EXCLUDED') !== (reason !== null)) fail('an exclusion reason does not match the state');
    const periodEnd = raw.period_end === null || raw.period_end === undefined ? null : calendarDate(raw.period_end, 'period_end');
    oneOf(raw.source, SOURCES, 'source');
    oneOf(raw.verification, VERIFICATIONS, 'verification');
    return {
      recordId: recordId as string,
      periodStart: calendarDate(raw.period_start, 'period_start'),
      periodEnd,
      periodLengthDays: optionalInteger(raw.period_length_days, 1, 4_000, 'period_length_days'),
      state,
      exclusionReason: reason,
      intervalToNextDays: optionalInteger(raw.interval_to_next_days, 1, 40_000, 'interval_to_next_days'),
      intervalSetAside: boolean(raw.interval_set_aside, 'interval_set_aside'),
      recoveredFromOverlap: boolean(raw.recovered_from_overlap, 'recovered_from_overlap'),
      linkedObservationCount: integer(raw.linked_observation_count, 0, 5_000, 'linked_observation_count'),
    };
  });
  if (status === 'GENERATED' && history.length === 0 && sent.cycleRecordIds.length > 0) fail('a generated analysis has no history');

  const windows = list(body.variability, WINDOW_LABELS.length, 'variability');
  if (windows.length !== WINDOW_LABELS.length) fail('the variability windows are not the four expected');
  const variability = windows.map((raw, index): ValidatedWindow => {
    if (!isObject(raw)) return fail('a variability window is not an object');
    if (raw.label !== WINDOW_LABELS[index]) fail('the variability windows are out of order');
    return {
      label: WINDOW_LABELS[index],
      intervalCount: integer(raw.interval_count, 0, 1_000, 'interval_count'),
      medianDays: optionalNumber(raw.median_days, 0, 40_000, 'median_days'),
      meanDays: optionalNumber(raw.mean_days, 0, 40_000, 'mean_days'),
      minimumDays: optionalInteger(raw.minimum_days, 1, 40_000, 'minimum_days'),
      maximumDays: optionalInteger(raw.maximum_days, 1, 40_000, 'maximum_days'),
      rangeDays: optionalInteger(raw.range_days, 0, 40_000, 'range_days'),
      madDays: optionalNumber(raw.mad_days, 0, 40_000, 'mad_days'),
      standardDeviationDays: optionalNumber(raw.standard_deviation_days, 0, 40_000, 'standard_deviation_days'),
      coefficientOfVariation: optionalNumber(raw.coefficient_of_variation, 0, 1_000, 'coefficient_of_variation'),
    };
  });

  if (!isObject(body.variability_flag)) fail('no variability flag');
  const flagStatus = oneOf(body.variability_flag.status, FLAG_STATUSES, 'flag status');
  const flag = {
    status: flagStatus,
    exceedsThreshold: body.variability_flag.exceeds_threshold === null || body.variability_flag.exceeds_threshold === undefined ? null : boolean(body.variability_flag.exceeds_threshold, 'exceeds_threshold'),
    windowCycles: optionalInteger(body.variability_flag.window_cycles, 1, 1_000, 'window_cycles'),
    maxRangeDays: optionalNumber(body.variability_flag.max_range_days, 0, 1_000, 'max_range_days'),
    observedRangeDays: optionalInteger(body.variability_flag.observed_range_days, 0, 40_000, 'observed_range_days'),
  };
  if (sent.rule === null && (flagStatus !== 'FLAG_INACTIVE' || flag.exceedsThreshold !== null)) fail('a flag was evaluated although no rule was sent');
  if (sent.rule !== null && (flagStatus === 'FLAG_INACTIVE' || flag.windowCycles !== sent.rule.window_cycles || flag.maxRangeDays !== sent.rule.max_range_days)) fail('the flag does not answer the rule that was sent');
  if ((flagStatus === 'EVALUATED') !== (flag.exceedsThreshold !== null && flag.observedRangeDays !== null)) fail('the flag is inconsistent');

  const trendList = list(body.trends, TREND_SERIES.length, 'trends');
  if (trendList.length !== TREND_SERIES.length) fail('the trends are not the two expected');
  const trends = trendList.map((raw, index): ValidatedTrend => {
    if (!isObject(raw)) return fail('a trend is not an object');
    if (raw.series !== TREND_SERIES[index]) fail('the trends are out of order');
    const trendStatus = oneOf(raw.status, ANALYTICS_STATUSES, 'trend status');
    const alpha = numberIn(raw.alpha, 0.000001, 0.5, 'alpha');
    const direction = raw.direction === null || raw.direction === undefined ? null : oneOf(raw.direction, TREND_DIRECTIONS, 'direction');
    const pValue = optionalNumber(raw.p_value, 0, 1, 'p_value');
    if ((trendStatus === 'GENERATED') !== (direction !== null && pValue !== null)) fail('a trend is inconsistent with its status');
    if ((direction === 'LENGTHENING' || direction === 'SHORTENING') && (pValue === null || pValue > alpha)) fail('a trend direction is not supported by its own p-value');
    return {
      series: TREND_SERIES[index],
      status: trendStatus,
      direction,
      sampleSize: integer(raw.sample_size, 0, 1_000, 'sample_size'),
      slopeDaysPerCycle: optionalNumber(raw.slope_days_per_cycle, -40_000, 40_000, 'slope'),
      changeOverWindowDays: optionalNumber(raw.change_over_window_days, -1_000_000, 1_000_000, 'change'),
      earlierMedianDays: optionalNumber(raw.earlier_median_days, 0, 40_000, 'earlier median'),
      laterMedianDays: optionalNumber(raw.later_median_days, 0, 40_000, 'later median'),
      pValue,
      alpha,
    };
  });

  const quality: Record<string, number | null> = {};
  if (!isObject(body.data_quality)) fail('no data quality');
  for (const key of ['accepted_cycle_count', 'interval_count', 'used_interval_count', 'set_aside_interval_count', 'excluded_record_count', 'merged_record_count', 'span_days', 'period_length_recorded_count']) {
    quality[key] = optionalInteger(body.data_quality[key], 0, 1_000_000, `data_quality.${key}`);
  }
  quality.unverified_share = optionalNumber(body.data_quality.unverified_share, 0, 1, 'unverified_share');

  return { engineVersion, status, history, variability, flag, trends, dataQuality: quality, limitations: codes(body.limitations, ANALYTICS_LIMITATIONS, 'limitations') };
}

/** Strict validation of the patterns answer: exactly the three kinds, evidence a subset of what was sent, shape consistent with status. */
export function validatePatternsResponse(response: unknown, sent: SentAnalytics): ValidatedPatterns {
  const { body, status, engineVersion } = header(response, sent);
  const cycleIds = new Set(sent.cycleRecordIds);
  const observationIds = new Set(sent.observationIds);

  if (!isObject(body.parameters)) fail('no pattern parameters');
  const parameters: Record<string, number> = {};
  for (const key of ['window_cycles', 'min_occurrences', 'band_mad_multiple', 'band_floor_days', 'min_intervals', 'spotting_window_days', 'spotting_min_cycles']) {
    parameters[key] = numberIn(body.parameters[key], 0, 1_000, `parameters.${key}`);
  }

  const items = list(body.results, PATTERN_KINDS.length, 'results');
  if (items.length !== PATTERN_KINDS.length) fail('the pattern results are not the three expected');
  const results = items.map((raw, index) => {
    if (!isObject(raw)) return fail('a pattern result is not an object');
    if (raw.kind !== PATTERN_KINDS[index]) fail('the pattern results are out of order');
    const patternStatus = oneOf(raw.status, PATTERN_STATUSES, 'pattern status');
    const recordIds = list(raw.evidence_record_ids, MAX_LIST * 20, 'evidence_record_ids').map((id) => (typeof id === 'string' && cycleIds.has(id) ? id : fail('a pattern cites a record that was not sent')));
    const observations = list(raw.evidence_observation_ids, MAX_LIST * 20, 'evidence_observation_ids').map((id) => (typeof id === 'string' && observationIds.has(id) ? id : fail('a pattern cites an observation that was not sent')));
    if (new Set(recordIds).size !== recordIds.length || new Set(observations).size !== observations.length) fail('a pattern repeats an evidence record');
    if ((patternStatus === 'PRESENT') !== (recordIds.length > 0)) fail('evidence does not match the pattern status');
    return {
      kind: PATTERN_KINDS[index],
      status: patternStatus,
      occurrences: integer(raw.occurrences, 0, 1_000, 'occurrences'),
      cyclesConsidered: integer(raw.cycles_considered, 0, 1_000, 'cycles_considered'),
      usualRangeLowDays: optionalNumber(raw.usual_range_low_days, -40_000, 40_000, 'usual_range_low_days'),
      usualRangeHighDays: optionalNumber(raw.usual_range_high_days, -40_000, 40_000, 'usual_range_high_days'),
      cycleDayFrom: optionalInteger(raw.cycle_day_from, 1, 1_000, 'cycle_day_from'),
      cycleDayTo: optionalInteger(raw.cycle_day_to, 1, 1_000, 'cycle_day_to'),
      evidenceRecordIds: recordIds as string[],
      evidenceObservationIds: observations as string[],
    };
  });
  return { engineVersion, status, parameters, results, limitations: codes(body.limitations, ANALYTICS_LIMITATIONS, 'limitations') };
}
