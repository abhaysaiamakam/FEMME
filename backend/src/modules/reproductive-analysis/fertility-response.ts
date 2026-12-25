import type { AnalysisRunOutput, JsonObject } from '../findings/analysis-definition.js';
import { sha256 } from './intelligence-client.js';
import {
  ABSTENTIONS, DISCLAIMERS, FLAGS, IntelligenceResponseError, MAX_LIST, MAX_TEXT, REASON_MAP, STATUSES,
  calendarDate, codes, dayNumber, fail, isObject, numberIn, oneOf, optionalNumber, texts,
} from './validation-helpers.js';

const TYPES = ['OVULATION', 'FERTILE_WINDOW_START', 'FERTILE_WINDOW_END'] as const;
const METHODS = ['fertility_calendar', 'fertility_bbt_shift', 'fertility_lh_surge'] as const;
/** An estimate may lie in the recent past (ovulation already seen in the chart) or ahead; both are bounded. */
const MAX_PAST_DAYS = 90;
const MAX_AHEAD_DAYS = 120;

export { IntelligenceResponseError };

/**
 * Strict validation of a fertility answer. As for the next-period answer, the stored finding is rebuilt from validated
 * fields only. Additionally: exactly the three estimates, in order (the window start no later than ovulation, the end no
 * earlier), one band each that contains it, no claimed coverage (the bands are the rule's stated spread), and weights
 * that add up.
 */
export function validateFertilityResponse(response: unknown, sent: { raw: Buffer; analysisDate: string; recordIds: readonly string[] }): AnalysisRunOutput {
  if (!isObject(response)) return fail('the response is not an object');
  if (response.schema_version !== '1.0') fail('unknown schema version');
  const status = oneOf(response.status, STATUSES, 'status');
  if (response.request_sha256 !== sha256(sent.raw)) fail('the service did not analyse the request that was sent');
  if (calendarDate(response.analyzed_on, 'analyzed_on') !== sent.analysisDate) fail('the analysis date is not the one requested');
  if (typeof response.algorithm_version !== 'string' || !response.algorithm_version.startsWith('reproductive-fertility-engine') || response.algorithm_version.length > 100) fail('not the fertility engine');
  const engineVersion = response.algorithm_version as string;

  if (codes(response.disclaimers, DISCLAIMERS, 'disclaimers').length !== DISCLAIMERS.length) fail('the mandatory disclaimers are missing');
  codes(response.context_flags, FLAGS, 'context_flags');
  const abstentions = codes(response.abstention_reasons, ABSTENTIONS, 'abstention_reasons');
  const limitations = texts(response.limitations, 'limitations');
  const predictions = response.predictions;
  if (!Array.isArray(predictions)) fail('predictions is not a list');

  const quality: JsonObject = {};
  if (isObject(response.data_quality)) {
    for (const key of ['accepted_interval_count', 'used_interval_count', 'days_since_last_period_start', 'interval_range_days', 'bbt_reading_count', 'lh_positive_count']) {
      const value = optionalNumber(response.data_quality[key], -1, 1_000_000, `data_quality.${key}`);
      if (value !== null) quality[key] = value;
    }
  }

  if (status !== 'GENERATED') {
    if ((predictions as unknown[]).length !== 0) fail('a withheld analysis carries a prediction');
    if (abstentions.length === 0) fail('a withheld analysis gives no reason');
    return {
      outcome: 'INSUFFICIENT_DATA',
      reasons: [...new Set(abstentions.map((code) => REASON_MAP[code]))],
      dataQuality: { engineStatus: status, engineAbstentionReasons: abstentions, engineVersion, ...quality },
      missingInformation: abstentions.includes('NO_OVULATION_EVIDENCE') ? ['A temperature shift or a positive ovulation test in this cycle, or steadier recorded cycle lengths'] : [],
      limitations: limitations.length ? limitations : ['No estimate was made.'],
      uncertainty: { level: 'NOT_ESTIMATED' },
    };
  }

  if (abstentions.length !== 0 || (predictions as unknown[]).length !== TYPES.length) fail('a generated analysis is inconsistent');
  const sentIds = new Set(sent.recordIds);
  const first = dayNumber(sent.analysisDate);
  const byType = new Map<string, JsonObject>();
  let shared: { evidence: string[]; flags: string[]; methods: JsonObject[]; explanation: string; limitations: string[] } | null = null;

  for (const raw of predictions as unknown[]) {
    if (!isObject(raw)) return fail('a prediction is not an object');
    const type = oneOf(raw.type, TYPES, 'type');
    if (byType.has(type)) fail('a prediction type is repeated');
    const date = calendarDate(raw.predicted_date, 'predicted_date');
    const offset = (dayNumber(date) - first) / 86_400_000;
    if (offset < -MAX_PAST_DAYS || offset > MAX_AHEAD_DAYS) fail('an estimate is not plausible');
    if (raw.confidence !== null && raw.confidence !== undefined) fail('a rule-spread estimate claims a coverage');
    if (oneOf(raw.calibration_basis, ['RULE_SPREAD'] as const, 'calibration basis') !== 'RULE_SPREAD') fail('unexpected calibration basis');
    const bands = raw.intervals;
    if (!Array.isArray(bands) || bands.length !== 1 || !isObject(bands[0])) return fail('an estimate has not exactly one band');
    if (bands[0].level !== null && bands[0].level !== undefined) fail('a rule-spread band claims a level');
    const lower = calendarDate(bands[0].lower, 'band lower');
    const upper = calendarDate(bands[0].upper, 'band upper');
    if (!(dayNumber(lower) <= dayNumber(date) && dayNumber(date) <= dayNumber(upper))) fail('a band does not contain its estimate');

    const evidence = raw.evidence_record_ids;
    if (!Array.isArray(evidence) || evidence.length === 0 || evidence.length > MAX_LIST * 20 || new Set(evidence).size !== evidence.length) return fail('the evidence list is unusable');
    if (evidence.some((id) => typeof id !== 'string' || !sentIds.has(id))) fail('the evidence cites a record that was not sent');
    const methods = raw.model_contributions;
    if (!Array.isArray(methods) || methods.length === 0 || methods.length > 2) return fail('the methods are unusable');
    const rebuilt: JsonObject[] = methods.map((item) => {
      if (!isObject(item) || typeof item.model_id !== 'string' || !(METHODS as readonly string[]).includes(item.model_id)) return fail('an unknown method');
      return { method: item.model_id, weight: numberIn(item.weight, 0, 1, 'weight') };
    });
    if (Math.abs(rebuilt.reduce((sum, item) => sum + (item.weight as number), 0) - 1) > 1e-6) fail('the method weights do not add up to 1');
    if (codes(raw.disclaimers, DISCLAIMERS, 'prediction disclaimers').length !== DISCLAIMERS.length) fail('a prediction lacks the mandatory disclaimers');
    const flags = codes(raw.context_flags, FLAGS, 'prediction flags');
    if (typeof raw.explanation !== 'string' || raw.explanation.length === 0 || raw.explanation.length > MAX_TEXT) fail('no explanation');
    const own = texts(raw.limitations, 'prediction limitations');
    shared ??= { evidence: evidence as string[], flags, methods: rebuilt, explanation: raw.explanation as string, limitations: own };
    byType.set(type, { date, band: { lower, upper } });
  }

  const ovulation = byType.get('OVULATION');
  const start = byType.get('FERTILE_WINDOW_START');
  const end = byType.get('FERTILE_WINDOW_END');
  if (!ovulation || !start || !end || !shared) return fail('an estimate is missing');
  if (!(dayNumber(start.date as string) <= dayNumber(ovulation.date as string) && dayNumber(ovulation.date as string) <= dayNumber(end.date as string))) fail('the window does not surround ovulation');
  const merged = [...new Set([...shared.limitations, ...limitations])];
  if (merged.length === 0) fail('estimates without limitations');

  return {
    outcome: 'RESULT',
    result: {
      ovulation,
      fertileWindow: { start, end },
      methods: shared.methods,
      calibrationBasis: 'RULE_SPREAD',
      contextFlags: shared.flags,
      disclaimers: [...DISCLAIMERS],
      evidenceRecordIds: shared.evidence,
      explanation: shared.explanation,
      engineVersion,
    },
    dataQuality: { engineStatus: status, engineVersion, ...quality },
    missingInformation: [],
    limitations: merged.slice(0, 100),
    uncertainty: { calibrationBasis: 'RULE_SPREAD', coverageClaimed: false },
  };
}
