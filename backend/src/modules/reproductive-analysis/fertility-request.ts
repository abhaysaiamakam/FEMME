import type { AnalysisRunInput, CollectedTable, JsonObject } from '../findings/analysis-definition.js';
import { parseFertilityParameters } from './fertility-parameters.js';
import { CONTRACEPTION_END_PRECISION, HORMONAL_METHODS, MAX_CYCLE_RECORDS, buildReproductiveRequest } from './reproductive-request.js';

/** The route's limit (contracts/intelligence/reproductive-analysis.request.json). */
export const MAX_OBSERVATIONS = 5000;
/** Only recent observations matter for the current cycle; older ones are neither read into the request nor hashed. */
export const OBSERVATION_LOOKBACK_DAYS = 400;

/** Columns read from observations. Free text (notes, details) is never read. */
export const OBSERVATION_COLUMNS = ['id', 'type', 'observedOn', 'valueCode', 'numericValue', 'temperatureUnit', 'source', 'verification'] as const;

const rowsOf = (input: AnalysisRunInput, table: string): JsonObject[] => input.tables.find((item: CollectedTable) => item.table === table)?.rows ?? [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const day = (date: Date) => date.toISOString().slice(0, 10);

/** The last day a date of this precision can mean: a month or year is stored as its first day. */
function lastDayOf(stored: string, precision: unknown): string {
  const end = new Date(`${stored}T00:00:00Z`);
  if (precision === 'MONTH') end.setUTCMonth(end.getUTCMonth() + 1, 0);
  if (precision === 'YEAR') end.setUTCFullYear(end.getUTCFullYear(), 11, 31);
  return day(end);
}

/**
 * The latest day a hormonal method she has stopped can have ended (R-57, D3), never later than yesterday. A method
 * still active, or stopped on an unknown date, is sent as active instead and holds the estimate back.
 */
function hormonalContraceptionEndedOn(rows: JsonObject[], today: string): string | null {
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  let latest: string | null = null;
  for (const row of rows) {
    if (!HORMONAL_METHODS.has(text(row.method)) || typeof row.endedOn !== 'string' || row.endedOn >= today) continue;
    const last = lastDayOf(row.endedOn, row[CONTRACEPTION_END_PRECISION]);
    const ended = last < today ? last : day(yesterday);
    if (latest === null || ended > latest) latest = ended;
  }
  return latest;
}

export interface FertilityRequest {
  body: Buffer;
  /** Cycle records and observations sent: the evidence the answer may cite. */
  recordIds: string[];
}

/** The next-period request plus recent observations and the rule's parameters (D1: mechanism, numbers from a rule). */
export function buildFertilityRequest(input: AnalysisRunInput): FertilityRequest {
  const base = buildReproductiveRequest(input);
  const request = JSON.parse(base.body.toString('utf8')) as Record<string, unknown>;

  const rule = input.rules[0];
  const parameters = parseFertilityParameters(rule?.parameters);

  const cutoff = new Date(`${input.evaluationDate}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - OBSERVATION_LOOKBACK_DAYS);
  const earliest = cutoff.toISOString().slice(0, 10);
  const observations = rowsOf(input, 'ReproductiveObservation')
    .filter((row) => typeof row.id === 'string' && typeof row.observedOn === 'string' && row.observedOn >= earliest && row.observedOn <= input.evaluationDate)
    .sort((a, b) => (text(a.observedOn) + text(a.id) < text(b.observedOn) + text(b.id) ? -1 : 1))
    .slice(-MAX_OBSERVATIONS)
    .map((row) => ({
      id: text(row.id),
      type: text(row.type),
      observed_on: text(row.observedOn),
      ...(typeof row.valueCode === 'string' ? { value_code: row.valueCode } : {}),
      ...(typeof row.numericValue === 'number' ? { numeric_value: row.numericValue } : {}),
      ...(typeof row.temperatureUnit === 'string' ? { temperature_unit: row.temperatureUnit } : {}),
      source: text(row.source),
      verification: text(row.verification),
    }));

  const ended = hormonalContraceptionEndedOn(rowsOf(input, 'ContraceptionPeriod'), input.evaluationDate);
  const context = { ...(request.context as Record<string, unknown>), ...(ended ? { hormonal_contraception_ended_on: ended } : {}) };
  const body = Buffer.from(JSON.stringify({ ...request, context, observations, fertility: parameters }), 'utf8');
  return { body, recordIds: [...base.cycleRecordIds, ...observations.map((item) => item.id)] };
}

export { MAX_CYCLE_RECORDS };
