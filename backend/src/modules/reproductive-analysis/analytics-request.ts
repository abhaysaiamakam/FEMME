import type { AnalysisRunInput, CollectedTable, JsonObject } from '../findings/analysis-definition.js';
import { MAX_CYCLE_RECORDS } from './reproductive-request.js';

/** The routes' limits (contracts/intelligence/cycle-analytics.request.json). */
export const MAX_ANALYTICS_OBSERVATIONS = 5000;

export const CYCLE_ANALYTICS_PATH = '/internal/v1/reproductive/cycle-analytics';
export const CYCLE_PATTERNS_PATH = '/internal/v1/reproductive/cycle-patterns';

/** The variability rule's parameter names (REP-043): the threshold comes from an approved registry rule, never from code. */
export const VARIABILITY_RULE_KEY = 'cycle-variability-threshold';

/** Columns read from cycle records and observations for analytics. Free text (notes, details) is never read. */
export const ANALYTICS_CYCLE_COLUMNS = ['id', 'periodStart', 'periodEnd', 'source', 'verification'] as const;
export const ANALYTICS_OBSERVATION_COLUMNS = ['id', 'cycleRecordId', 'type', 'observedOn', 'valueCode', 'source', 'verification'] as const;
export const PATTERN_OBSERVATION_TYPES = ['SPOTTING', 'INTERMENSTRUAL_BLEEDING'] as const;

export interface VariabilityRuleParameters {
  window_cycles: number;
  max_range_days: number;
}

export interface AnalyticsRows {
  cycles: JsonObject[];
  observations: JsonObject[];
  ongoingPregnancy: boolean;
}

export interface AnalyticsRequest {
  /** The exact bytes sent; their SHA-256 must come back as `request_sha256`. */
  body: Buffer;
  cycleRecordIds: string[];
  observationIds: string[];
  /** More records than the request carries exist (only the newest are sent). */
  truncated: boolean;
}

const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const rowsOf = (input: AnalysisRunInput, table: string): JsonObject[] => input.tables.find((item: CollectedTable) => item.table === table)?.rows ?? [];

/** Rows from the findings store's collected tables (the patterns analysis). */
export function rowsFromRunInput(input: AnalysisRunInput): AnalyticsRows {
  return {
    cycles: rowsOf(input, 'CycleRecord'),
    observations: rowsOf(input, 'ReproductiveObservation'),
    ongoingPregnancy: rowsOf(input, 'Pregnancy').some((row) => row.status === 'ONGOING'),
  };
}

/**
 * The minimal request (plan §3.1, §3.2): the newest cycle records, the observations the route needs (those linked to a
 * cycle for the history; spotting for patterns), whether a pregnancy is ongoing, and the variability rule's
 * parameters when a reviewed rule exists. No names, no notes. The bytes are deterministic: same rows, same body.
 */
export function buildAnalyticsRequest(
  rows: AnalyticsRows,
  analysisDate: string,
  options: { kind: 'ANALYTICS' | 'PATTERNS'; rule?: VariabilityRuleParameters | null },
): AnalyticsRequest {
  const ordered = rows.cycles
    .filter((row) => isString(row.id) && isString(row.periodStart))
    .sort((a, b) => (text(a.periodStart) + text(a.id) < text(b.periodStart) + text(b.id) ? -1 : 1));
  const cycles = ordered.slice(-MAX_CYCLE_RECORDS);
  const cycleHistory = cycles.map((row) => ({
    id: text(row.id),
    period_start: text(row.periodStart),
    ...(isString(row.periodEnd) ? { period_end: row.periodEnd } : {}),
    source: text(row.source),
    verification: text(row.verification),
  }));

  const wanted = rows.observations.filter((row) => {
    if (!isString(row.id) || !isString(row.observedOn)) return false;
    return options.kind === 'PATTERNS'
      ? (PATTERN_OBSERVATION_TYPES as readonly string[]).includes(text(row.type))
      : isString(row.cycleRecordId);
  });
  const sortedObservations = wanted.sort((a, b) => (text(a.observedOn) + text(a.id) < text(b.observedOn) + text(b.id) ? -1 : 1));
  const observations = sortedObservations.slice(-MAX_ANALYTICS_OBSERVATIONS).map((row) => ({
    id: text(row.id),
    ...(isString(row.cycleRecordId) ? { cycle_record_id: row.cycleRecordId } : {}),
    type: text(row.type),
    observed_on: text(row.observedOn),
    ...(isString(row.valueCode) ? { value_code: row.valueCode } : {}),
    source: text(row.source),
    verification: text(row.verification),
  }));

  const request = {
    schema_version: '1.0',
    analysis_date: analysisDate,
    cycle_history: cycleHistory,
    observations,
    context: { ongoing_pregnancy: rows.ongoingPregnancy, active_contraception: [] },
    ...(options.rule ? { variability_rule: { window_cycles: options.rule.window_cycles, max_range_days: options.rule.max_range_days } } : {}),
  };
  return {
    body: Buffer.from(JSON.stringify(request), 'utf8'),
    cycleRecordIds: cycleHistory.map((record) => record.id),
    observationIds: observations.map((item) => item.id),
    truncated: ordered.length > cycles.length || wanted.length > observations.length,
  };
}

/** The parameters of an approved variability rule, exactly the agreed names and nothing else; null when unusable. */
export function parseVariabilityRule(value: unknown): VariabilityRuleParameters | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('window_cycles') || !keys.includes('max_range_days')) return null;
  const { window_cycles: windowCycles, max_range_days: maxRange } = value as Record<string, unknown>;
  if (typeof windowCycles !== 'number' || !Number.isInteger(windowCycles) || windowCycles < 3 || windowCycles > 24) return null;
  if (typeof maxRange !== 'number' || !Number.isFinite(maxRange) || maxRange < 1 || maxRange > 120) return null;
  return { window_cycles: windowCycles, max_range_days: maxRange };
}
