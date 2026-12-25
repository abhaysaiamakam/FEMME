import type { AnalysisRunOutput, JsonObject } from '../findings/analysis-definition.js';
import { sha256 } from './intelligence-client.js';
import {
  ABSTENTIONS, BASES, DISCLAIMERS, FLAGS, IntelligenceResponseError, MAX_HORIZON_DAYS, MAX_LIST, MAX_TEXT, REASON_MAP, REQUIRED_LEVELS, STATUSES,
  calendarDate, codes, dayNumber, fail, isObject, numberIn, oneOf, optionalNumber, texts,
} from './validation-helpers.js';

export { IntelligenceResponseError };

/**
 * Strict validation of the service's answer (plan §3.2). Everything that becomes a stored finding is rebuilt from
 * validated fields; nothing the service sends is stored as it came. Checks: it is the answer to *this* request
 * (hash of the exact bytes sent, analysis date), only known codes, dates real and plausible, intervals ordered and
 * nested, evidence a subset of what was sent, weights a distribution, sizes bounded, the mandatory disclaimers present.
 */
export function validateReproductiveResponse(response: unknown, sent: { raw: Buffer; analysisDate: string; cycleRecordIds: readonly string[] }): AnalysisRunOutput {
  if (!isObject(response)) return fail('the response is not an object');
  if (response.schema_version !== '1.0') fail('unknown schema version');
  const status = oneOf(response.status, STATUSES, 'status');
  if (response.request_sha256 !== sha256(sent.raw)) fail('the service did not analyse the request that was sent');
  if (calendarDate(response.analyzed_on, 'analyzed_on') !== sent.analysisDate) fail('the analysis date is not the one requested');
  if (typeof response.algorithm_version !== 'string' || response.algorithm_version.length === 0 || response.algorithm_version.length > 100) fail('no engine version');
  const engineVersion = response.algorithm_version as string;

  const disclaimers = codes(response.disclaimers, DISCLAIMERS, 'disclaimers');
  if (disclaimers.length !== DISCLAIMERS.length) fail('the mandatory disclaimers are missing');
  codes(response.context_flags, FLAGS, 'context_flags');   // validated, then rebuilt from the prediction's own flags below
  const abstentions = codes(response.abstention_reasons, ABSTENTIONS, 'abstention_reasons');
  const limitations = texts(response.limitations, 'limitations');
  const predictions = response.predictions;
  if (!Array.isArray(predictions) || predictions.length > 1) fail('predictions is not zero or one entry');

  const dataQuality = isObject(response.data_quality) ? response.data_quality : null;
  const quality: JsonObject = {};
  if (dataQuality) {
    for (const key of ['accepted_interval_count', 'used_interval_count', 'set_aside_interval_count', 'days_since_last_period_start', 'interval_median_days', 'interval_mad_days', 'interval_range_days', 'unverified_share']) {
      const value = optionalNumber(dataQuality[key], -1, 1_000_000, `data_quality.${key}`);
      if (value !== null) quality[key] = value;
    }
    for (const key of ['recovered_record_ids', 'merged_record_ids']) {
      const ids = dataQuality[key];
      if (Array.isArray(ids)) quality[`${key.replace('_record_ids', '')}_record_count`] = Math.min(ids.length, MAX_LIST * 20);
    }
  }
  const backtest: JsonObject = {};
  if (isObject(response.backtest)) {
    for (const key of ['points', 'interval_hits', 'interval_trials']) backtest[key] = numberIn(response.backtest[key], 0, 100_000, `backtest.${key}`);
    for (const key of ['mean_absolute_error_days', 'naive_last_interval_error_days', 'skill_vs_naive']) {
      const value = optionalNumber(response.backtest[key], -1_000, 1_000, `backtest.${key}`);
      if (value !== null) backtest[key] = value;
    }
  }

  if (status !== 'GENERATED') {
    if (predictions.length !== 0) fail('a withheld analysis carries a prediction');
    if (abstentions.length === 0) fail('a withheld analysis gives no reason');
    return {
      outcome: 'INSUFFICIENT_DATA',
      reasons: [...new Set(abstentions.map((code) => REASON_MAP[code]))],
      dataQuality: { engineStatus: status, engineAbstentionReasons: abstentions, engineVersion, ...quality, ...(Object.keys(backtest).length ? { backtest } : {}) },
      missingInformation: abstentions.includes('INSUFFICIENT_INTERVALS') || abstentions.includes('NO_USABLE_HISTORY') ? ['Recorded period start dates (at least four)'] : [],
      limitations: limitations.length ? limitations : ['No estimate was made.'],
      uncertainty: { level: 'NOT_ESTIMATED' },
    };
  }

  if (abstentions.length !== 0 || predictions.length !== 1) fail('a generated analysis is inconsistent');
  const candidate = predictions[0];
  if (!isObject(candidate)) return fail('the prediction is not an object');
  oneOf(candidate.type, ['NEXT_PERIOD'], 'type');
  const predictedDate = calendarDate(candidate.predicted_date, 'predicted_date');
  const lead = (dayNumber(predictedDate) - dayNumber(sent.analysisDate)) / 86_400_000;
  if (lead < 1 || lead > MAX_HORIZON_DAYS) fail('the predicted date is not plausible');

  const bands = candidate.intervals;
  if (!Array.isArray(bands) || bands.length !== REQUIRED_LEVELS.length) return fail('the intervals are not the two agreed levels');
  const intervals = bands.map((band) => {
    if (!isObject(band)) return fail('an interval is not an object');
    return { level: numberIn(band.level, 0.01, 0.99, 'interval level'), lower: calendarDate(band.lower, 'interval lower'), upper: calendarDate(band.upper, 'interval upper') };
  });
  intervals.sort((a, b) => a.level - b.level);
  if (intervals.some((band, index) => band.level !== REQUIRED_LEVELS[index])) fail('the interval levels are not 0.8 and 0.9');
  for (const band of intervals) {
    if (!(dayNumber(band.lower) <= dayNumber(predictedDate) && dayNumber(predictedDate) <= dayNumber(band.upper))) fail('an interval does not contain the estimate');
    if (dayNumber(band.lower) <= dayNumber(sent.analysisDate)) fail('an interval starts in the past');
  }
  if (!(dayNumber(intervals[1].lower) <= dayNumber(intervals[0].lower) && dayNumber(intervals[0].upper) <= dayNumber(intervals[1].upper))) fail('the intervals are not nested');

  const evidence = candidate.evidence_record_ids;
  if (!Array.isArray(evidence) || evidence.length === 0 || evidence.length > MAX_LIST * 20 || new Set(evidence).size !== evidence.length) return fail('the evidence list is unusable');
  const sentIds = new Set(sent.cycleRecordIds);
  if (evidence.some((id) => typeof id !== 'string' || !sentIds.has(id))) fail('the evidence cites a record that was not sent');

  const contributions = candidate.model_contributions;
  if (!Array.isArray(contributions) || contributions.length === 0 || contributions.length > 16) return fail('the model contributions are unusable');
  const modelContributions: JsonObject[] = contributions.map((item) => {
    if (!isObject(item) || typeof item.model_id !== 'string' || typeof item.model_version !== 'string' || item.model_id.length > 100 || item.model_version.length > 50) return fail('a model contribution is malformed');
    const entry: JsonObject = { modelId: item.model_id, modelVersion: item.model_version, weight: numberIn(item.weight, 0, 1, 'weight'), backtestPoints: numberIn(item.backtest_points, 0, 100_000, 'backtest points') };
    const forecast = optionalNumber(item.forecast_interval_days, 0, 1_000, 'forecast');
    const error = optionalNumber(item.backtest_mean_absolute_error_days, 0, 1_000, 'backtest error');
    if (forecast !== null) entry.forecastIntervalDays = forecast;
    if (error !== null) entry.backtestMeanAbsoluteErrorDays = error;
    return entry;
  });
  if (Math.abs(modelContributions.reduce((sum, item) => sum + (item.weight as number), 0) - 1) > 1e-6) fail('the model weights do not add up to 1');

  const candidateDisclaimers = codes(candidate.disclaimers, DISCLAIMERS, 'prediction disclaimers');
  if (candidateDisclaimers.length !== DISCLAIMERS.length) fail('the prediction lacks the mandatory disclaimers');
  const candidateFlags = codes(candidate.context_flags, FLAGS, 'prediction flags');
  const basis = oneOf(candidate.calibration_basis, BASES, 'calibration basis');
  const observedCoverage = optionalNumber(candidate.confidence, 0, 1, 'confidence');
  if (typeof candidate.explanation !== 'string' || candidate.explanation.length === 0 || candidate.explanation.length > MAX_TEXT) fail('no explanation');
  const explanation = candidate.explanation as string;
  const predictionLimitations = texts(candidate.limitations, 'prediction limitations');
  const mergedLimitations = [...new Set([...predictionLimitations, ...limitations])];
  if (mergedLimitations.length === 0) fail('a prediction without limitations');

  return {
    outcome: 'RESULT',
    result: {
      predictionType: 'NEXT_PERIOD',
      predictedDate,
      intervals: intervals.map((band) => ({ level: band.level, lower: band.lower, upper: band.upper })),
      calibrationBasis: basis,
      observedCoverage,
      modelContributions,
      evidenceRecordIds: evidence as string[],
      contextFlags: candidateFlags,
      disclaimers: candidateDisclaimers,
      explanation,
      engineVersion,
    },
    dataQuality: { engineStatus: status, engineVersion, ...quality, ...(Object.keys(backtest).length ? { backtest } : {}) },
    missingInformation: [],
    limitations: mergedLimitations.slice(0, 100),
    uncertainty: { calibrationBasis: basis, intervalLevels: REQUIRED_LEVELS, observedCoverage, widened: candidateFlags.includes('SMALL_SAMPLE_WIDENED') },
  };
}
