import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AnalysisRunInput, JsonObject } from '../../findings/analysis-definition.js';
import {
  ANALYTICS_CYCLE_COLUMNS, ANALYTICS_OBSERVATION_COLUMNS, MAX_ANALYTICS_OBSERVATIONS, buildAnalyticsRequest, parseVariabilityRule, rowsFromRunInput,
  type AnalyticsRows,
} from '../analytics-request.js';
import { validateAnalyticsResponse, validatePatternsResponse, IntelligenceResponseError } from '../analytics-response.js';
import { PATTERN_FINDING_TYPES, PATTERN_LIMITATION, createCyclePatternsAnalysis, toPatternOutput } from '../cycle-patterns.analysis.js';
import { MAX_CYCLE_RECORDS } from '../reproductive-request.js';

const FIXTURES = join(import.meta.dirname, '../../../../../contracts/intelligence/fixtures/cycle-analytics');
const names = readdirSync(FIXTURES).filter((file) => file.endsWith('.request.json')).map((file) => file.replace('.request.json', ''));

interface Scenario {
  raw: Buffer;
  request: { analysis_date: string; cycle_history: Array<{ id: string }>; observations: Array<{ id: string }>; variability_rule?: { window_cycles: number; max_range_days: number } };
  analytics: Record<string, any>;
  patterns: Record<string, any>;
  sent: { raw: Buffer; analysisDate: string; cycleRecordIds: string[]; observationIds: string[]; rule: { window_cycles: number; max_range_days: number } | null };
}
const scenario = (name: string): Scenario => {
  const raw = readFileSync(join(FIXTURES, `${name}.request.json`));
  const request = JSON.parse(raw.toString('utf8')) as Scenario['request'];
  return {
    raw,
    request,
    analytics: JSON.parse(readFileSync(join(FIXTURES, `${name}.analytics.response.json`), 'utf8')),
    patterns: JSON.parse(readFileSync(join(FIXTURES, `${name}.patterns.response.json`), 'utf8')),
    sent: { raw, analysisDate: request.analysis_date, cycleRecordIds: request.cycle_history.map((r) => r.id), observationIds: request.observations.map((o) => o.id), rule: request.variability_rule ?? null },
  };
};

const cycle = (index: number, over: JsonObject = {}): JsonObject => ({
  id: `c${String(index).padStart(4, '0')}`,
  periodStart: new Date(Date.UTC(2000, 0, 1) + index * 28 * 86_400_000).toISOString().slice(0, 10),
  periodEnd: new Date(Date.UTC(2000, 0, 5) + index * 28 * 86_400_000).toISOString().slice(0, 10),
  source: 'USER_ENTERED',
  verification: 'USER_CONFIRMED',
  cycleNotes: 'SENTINEL-NOTE',
  ...over,
});
const observation = (index: number, over: JsonObject = {}): JsonObject => ({
  id: `o${String(index).padStart(5, '0')}`, cycleRecordId: 'c0001', type: 'SPOTTING', observedOn: `2001-01-${String((index % 27) + 1).padStart(2, '0')}`, valueCode: 'PRESENT',
  source: 'USER_ENTERED', verification: 'USER_CONFIRMED', details: 'SENTINEL-DETAIL', ...over,
});
const rows = (cycles: JsonObject[], observations: JsonObject[] = [], ongoingPregnancy = false): AnalyticsRows => ({ cycles, observations, ongoingPregnancy });
const body = (request: ReturnType<typeof buildAnalyticsRequest>) => JSON.parse(request.body.toString('utf8')) as Record<string, any>;

describe('the analytics request (REP-003, REP-007: only what the route needs)', () => {
  it('sends the newest cycle records in order with only the agreed columns, and never notes', () => {
    const built = buildAnalyticsRequest(rows([cycle(2), cycle(0), cycle(1)]), '2026-06-01', { kind: 'ANALYTICS' });
    const sent = body(built);
    expect(sent.cycle_history.map((r: { id: string }) => r.id)).toEqual(['c0000', 'c0001', 'c0002']);
    expect(Object.keys(sent.cycle_history[0]).sort()).toEqual(['id', 'period_end', 'period_start', 'source', 'verification']);
    expect(built.body.toString('utf8')).not.toContain('SENTINEL');
    expect(ANALYTICS_CYCLE_COLUMNS).not.toContain('cycleNotes');
    expect(sent).toMatchObject({ schema_version: '1.0', analysis_date: '2026-06-01', context: { ongoing_pregnancy: false, active_contraception: [] } });
    expect(Object.keys(sent).sort()).toEqual(['analysis_date', 'context', 'cycle_history', 'observations', 'schema_version']);
  });

  it('leaves out the period end of an open period, and rows without an identifier or a start', () => {
    const sent = body(buildAnalyticsRequest(rows([cycle(0, { periodEnd: null }), { ...cycle(1), id: '' }, { ...cycle(2), periodStart: null }]), '2026-06-01', { kind: 'ANALYTICS' }));
    expect(sent.cycle_history).toEqual([{ id: 'c0000', period_start: '2000-01-01', source: 'USER_ENTERED', verification: 'USER_CONFIRMED' }]);
  });

  it('sends at most the newest 500 cycle records and says when it left some out', () => {
    const many = Array.from({ length: MAX_CYCLE_RECORDS + 7 }, (_, index) => cycle(index));
    const built = buildAnalyticsRequest(rows(many), '2026-06-01', { kind: 'ANALYTICS' });
    expect(built.cycleRecordIds).toHaveLength(MAX_CYCLE_RECORDS);
    expect(built.cycleRecordIds[0]).toBe('c0007');
    expect(built.truncated).toBe(true);
    expect(buildAnalyticsRequest(rows(many.slice(0, 5)), '2026-06-01', { kind: 'ANALYTICS' }).truncated).toBe(false);
  });

  it('is deterministic: the same rows in any order give the same bytes', () => {
    const a = buildAnalyticsRequest(rows([cycle(0), cycle(1), cycle(2)], [observation(1), observation(2)]), '2026-06-01', { kind: 'ANALYTICS' });
    const b = buildAnalyticsRequest(rows([cycle(2), cycle(0), cycle(1)], [observation(2), observation(1)]), '2026-06-01', { kind: 'ANALYTICS' });
    expect(a.body.equals(b.body)).toBe(true);
  });

  it('sends for the history only the observations linked to a cycle, and for patterns only spotting, never details', () => {
    const observations = [observation(1), observation(2, { cycleRecordId: null }), observation(3, { type: 'BASAL_BODY_TEMPERATURE' }), observation(4, { type: 'INTERMENSTRUAL_BLEEDING', cycleRecordId: null })];
    const history = buildAnalyticsRequest(rows([cycle(0)], observations), '2026-06-01', { kind: 'ANALYTICS' });
    expect(history.observationIds).toEqual(['o00001', 'o00003']);
    const patterns = buildAnalyticsRequest(rows([cycle(0)], observations), '2026-06-01', { kind: 'PATTERNS' });
    expect(patterns.observationIds).toEqual(['o00001', 'o00002', 'o00004']);                  // spotting types, linked to a cycle or not
    expect(Object.keys(body(patterns).observations[0]).sort()).toEqual(['cycle_record_id', 'id', 'observed_on', 'source', 'type', 'value_code', 'verification']);
    expect(patterns.body.toString('utf8')).not.toContain('SENTINEL');
    expect(ANALYTICS_OBSERVATION_COLUMNS).not.toContain('details');
  });

  it('sends the newest observations only when there are more than the route allows, newest kept', () => {
    const many = Array.from({ length: MAX_ANALYTICS_OBSERVATIONS + 3 }, (_, index) => observation(index, { observedOn: new Date(Date.UTC(2001, 0, 1) + index * 86_400_000).toISOString().slice(0, 10) }));
    const built = buildAnalyticsRequest(rows([cycle(0)], many), '2026-06-01', { kind: 'PATTERNS' });
    expect(built.observationIds).toHaveLength(MAX_ANALYTICS_OBSERVATIONS);
    expect(built.observationIds[0]).toBe('o00003');
    expect(built.truncated).toBe(true);
  });

  it('carries an ongoing pregnancy and the variability rule only when there is one, with no other field', () => {
    const plain = body(buildAnalyticsRequest(rows([cycle(0)], [], true), '2026-06-01', { kind: 'ANALYTICS' }));
    expect(plain.context.ongoing_pregnancy).toBe(true);
    expect('variability_rule' in plain).toBe(false);
    const withRule = body(buildAnalyticsRequest(rows([cycle(0)]), '2026-06-01', { kind: 'ANALYTICS', rule: { window_cycles: 6, max_range_days: 7 } }));
    expect(withRule.variability_rule).toEqual({ window_cycles: 6, max_range_days: 7 });
  });

  it('reads the collected tables of a finding run, and a pregnancy only when it is ongoing', () => {
    const input = {
      evaluationDate: '2026-06-01', findingType: 'x', subjectKey: '', rules: [], records: [],
      tables: [
        { table: 'CycleRecord', fingerprint: 'a'.repeat(32), rows: [cycle(0)] },
        { table: 'Pregnancy', fingerprint: 'a'.repeat(32), rows: [{ id: 'p', status: 'ENDED' }] },
      ],
    } as unknown as AnalysisRunInput;
    expect(rowsFromRunInput(input)).toMatchObject({ ongoingPregnancy: false, observations: [] });
    (input.tables[1].rows[0] as JsonObject).status = 'ONGOING';
    expect(rowsFromRunInput(input).ongoingPregnancy).toBe(true);
  });
});

describe('the variability rule parameters (REP-043: the threshold belongs to a reviewed rule)', () => {
  it('accepts exactly the two agreed parameters within their ranges', () => {
    expect(parseVariabilityRule({ window_cycles: 6, max_range_days: 7 })).toEqual({ window_cycles: 6, max_range_days: 7 });
    expect(parseVariabilityRule({ window_cycles: 3, max_range_days: 1 })).not.toBeNull();
    expect(parseVariabilityRule({ window_cycles: 24, max_range_days: 120 })).not.toBeNull();
  });

  it.each([
    undefined, null, 5, 'x', [], { window_cycles: 6 }, { max_range_days: 7 }, { window_cycles: 6, max_range_days: 7, extra: 1 },
    { window_cycles: 2, max_range_days: 7 }, { window_cycles: 25, max_range_days: 7 }, { window_cycles: 6.5, max_range_days: 7 }, { window_cycles: '6', max_range_days: 7 },
    { window_cycles: 6, max_range_days: 0.5 }, { window_cycles: 6, max_range_days: 121 }, { window_cycles: 6, max_range_days: Number.NaN }, { window_cycles: 6, max_range_days: Number.POSITIVE_INFINITY },
  ])('refuses %j', (value) => {
    expect(parseVariabilityRule(value)).toBeNull();
  });
});

describe('the service answers, validated against every shared scenario', () => {
  it.each(names)('accepts the real answers for %s', (name) => {
    const s = scenario(name);
    const analytics = validateAnalyticsResponse(s.analytics, s.sent);
    expect(analytics.history).toHaveLength(s.analytics.history.length);
    const patterns = validatePatternsResponse(s.patterns, s.sent);
    expect(patterns.results.map((r) => r.kind)).toEqual(['RECURRING_SHORT_CYCLES', 'RECURRING_LONG_CYCLES', 'RECURRING_SPOTTING_TIMING']);
  });

  it('rebuilds what it returns from validated fields and carries nothing it was not told to', () => {
    const s = scenario('steady-ten-cycles');
    const response = structuredClone(s.analytics);
    response.history[0].SENTINEL = 'SENTINEL-EXTRA';
    response.SENTINEL_TOP = 'SENTINEL-EXTRA';
    expect(JSON.stringify(validateAnalyticsResponse(response, s.sent))).not.toContain('SENTINEL');
  });
});

describe('refuses an analytics answer that is not what the contract promises', () => {
  const base = () => scenario('steady-ten-cycles');
  const bad = (mutate: (response: Record<string, any>) => void, sent = base().sent) => {
    const response = structuredClone(base().analytics);
    mutate(response);
    expect(() => validateAnalyticsResponse(response, sent)).toThrow(IntelligenceResponseError);
  };

  it('another request, date, engine or version', () => {
    bad((r) => (r.request_sha256 = 'a'.repeat(64)));
    bad((r) => (r.request_sha256 = null));
    bad((r) => (r.analyzed_on = '2020-01-01'));
    bad((r) => (r.analyzed_on = '2026-13-45'));
    bad((r) => (r.schema_version = '2.0'));
    bad((r) => (r.algorithm_version = 'reproductive-engine-1.0.0'));
    bad((r) => (r.algorithm_version = 'x'.repeat(200)));
    bad((r) => (r.status = 'NOT_APPLICABLE'));
    bad(() => undefined, { ...base().sent, raw: Buffer.from('{}') });
  });

  it('history rows that cite records not sent, repeat one, or contradict themselves', () => {
    bad((r) => (r.history[0].record_id = 'not-sent'));
    bad((r) => (r.history[1].record_id = r.history[0].record_id));
    bad((r) => (r.history[0].state = 'EXCLUDED'));
    bad((r) => { r.history[0].state = 'EXCLUDED'; r.history[0].exclusion_reason = 'MADE_UP'; });
    bad((r) => (r.history[0].exclusion_reason = 'DUPLICATE_RECORD'));
    bad((r) => (r.history[0].state = 'SOMETHING'));
    bad((r) => (r.history[0].period_start = '2026-02-30'));
    bad((r) => (r.history[0].period_start = '2026-13-01'));
    bad((r) => (r.history[0].period_end = 'not a date'));
    bad((r) => (r.history[0].interval_to_next_days = 0));
    bad((r) => (r.history[0].interval_to_next_days = 1.5));
    bad((r) => (r.history[0].interval_set_aside = 'no'));
    bad((r) => (r.history[0].linked_observation_count = -1));
    bad((r) => (r.history[0].source = 'MADE_UP'));
    bad((r) => (r.history = [...r.history, ...r.history]));
    bad((r) => (r.history = 'rows'));
    bad((r) => (r.history = []));
  });

  it('an identifier cited more often than it was sent (the contract tolerates a repeated one, once per occurrence)', () => {
    const dup = scenario('exclusions-of-every-kind');
    expect(dup.sent.cycleRecordIds.filter((id) => id === 'dup')).toHaveLength(2);
    expect(() => validateAnalyticsResponse(dup.analytics, dup.sent)).not.toThrow();
    const response = structuredClone(dup.analytics);
    response.history.push(structuredClone(response.history.find((row: { record_id: string }) => row.record_id === 'dup')));
    expect(() => validateAnalyticsResponse(response, dup.sent)).toThrow(IntelligenceResponseError);
  });

  it('variability windows that are missing, reordered, or out of range', () => {
    bad((r) => r.variability.pop());
    bad((r) => r.variability.reverse());
    bad((r) => (r.variability[0].label = 'LAST_7'));
    bad((r) => (r.variability[0].median_days = -1));
    bad((r) => (r.variability[0].coefficient_of_variation = 'x'));
    bad((r) => (r.variability[0].interval_count = 1.5));
  });

  it('a flag evaluated when no rule was sent, or not the rule that was sent, or inconsistent', () => {
    bad((r) => (r.variability_flag.status = 'EVALUATED'));
    bad((r) => (r.variability_flag.exceeds_threshold = true));
    bad((r) => (r.variability_flag.status = 'SOMETHING'));
    const ruled = scenario('variability-flag-exceeded');
    const tamper = (mutate: (r: Record<string, any>) => void) => {
      const response = structuredClone(ruled.analytics);
      mutate(response);
      expect(() => validateAnalyticsResponse(response, ruled.sent)).toThrow(IntelligenceResponseError);
    };
    tamper((r) => (r.variability_flag.window_cycles = 5));
    tamper((r) => (r.variability_flag.max_range_days = 9));
    tamper((r) => (r.variability_flag.status = 'FLAG_INACTIVE'));
    tamper((r) => (r.variability_flag.exceeds_threshold = null));
    tamper((r) => (r.variability_flag.observed_range_days = null));
    expect(() => validateAnalyticsResponse(ruled.analytics, { ...ruled.sent, rule: null })).toThrow(IntelligenceResponseError);
    expect(() => validateAnalyticsResponse(ruled.analytics, { ...ruled.sent, rule: { window_cycles: 6, max_range_days: 8 } })).toThrow(IntelligenceResponseError);
  });

  it('trends that are missing, reordered, inconsistent with their status, or unsupported by their own p-value', () => {
    const rising = scenario('lengthening-eight');
    const tamper = (mutate: (r: Record<string, any>) => void) => {
      const response = structuredClone(rising.analytics);
      mutate(response);
      expect(() => validateAnalyticsResponse(response, rising.sent)).toThrow(IntelligenceResponseError);
    };
    tamper((r) => r.trends.pop());
    tamper((r) => r.trends.reverse());
    tamper((r) => (r.trends[0].series = 'SOMETHING'));
    tamper((r) => (r.trends[0].direction = 'FLATTENING'));
    tamper((r) => (r.trends[0].p_value = 0.5));                       // a direction the service's own p-value does not support
    tamper((r) => (r.trends[0].p_value = null));
    tamper((r) => (r.trends[0].alpha = 0));
    tamper((r) => (r.trends[0].alpha = 0.9));
    tamper((r) => (r.trends[0].status = 'INSUFFICIENT_DATA'));
    tamper((r) => (r.trends[0].slope_days_per_cycle = 'steep'));
    tamper((r) => (r.trends[0].sample_size = -1));
    expect(validateAnalyticsResponse(rising.analytics, rising.sent).trends[0]).toMatchObject({ direction: 'LENGTHENING', alpha: 0.05 });
  });

  it('data quality and limitations that are not numbers or known codes', () => {
    bad((r) => (r.data_quality.accepted_cycle_count = 'many'));
    bad((r) => (r.data_quality.unverified_share = 2));
    bad((r) => (r.data_quality = null));
    bad((r) => (r.limitations = ['MADE_UP']));
    bad((r) => (r.limitations = ['NO_USABLE_HISTORY', 'NO_USABLE_HISTORY']));
    bad((r) => (r.limitations = 'none'));
  });
});

describe('refuses a patterns answer that is not what the contract promises', () => {
  const base = () => scenario('recurring-long-cycles');
  const bad = (mutate: (response: Record<string, any>) => void, sent = base().sent) => {
    const response = structuredClone(base().patterns);
    mutate(response);
    expect(() => validatePatternsResponse(response, sent)).toThrow(IntelligenceResponseError);
  };

  it('another request or engine, or parameters that are not numbers', () => {
    bad((r) => (r.request_sha256 = 'b'.repeat(64)));
    bad((r) => (r.analyzed_on = '2020-01-01'));
    bad((r) => (r.algorithm_version = 'nope'));
    bad((r) => (r.parameters.window_cycles = 'eight'));
    bad((r) => delete r.parameters.spotting_min_cycles);
    bad((r) => (r.parameters = null));
  });

  it('results that are missing, reordered, repeated or unknown', () => {
    bad((r) => r.results.pop());
    bad((r) => r.results.reverse());
    bad((r) => (r.results[0].kind = 'RECURRING_SOMETHING'));
    bad((r) => (r.results[1].status = 'MAYBE'));
    bad((r) => (r.results = 'none'));
  });

  it('evidence that was not sent, repeats, or does not match the status', () => {
    bad((r) => (r.results[1].evidence_record_ids = ['not-sent']));
    bad((r) => (r.results[1].evidence_record_ids = [r.results[1].evidence_record_ids[0], r.results[1].evidence_record_ids[0]]));
    bad((r) => (r.results[1].evidence_record_ids = []));                                                    // PRESENT without evidence
    bad((r) => (r.results[0].evidence_record_ids = [base().sent.cycleRecordIds[0]]));                         // NOT_PRESENT with evidence
    bad((r) => (r.results[2].evidence_observation_ids = ['not-sent']));
    bad((r) => (r.results[1].occurrences = -1));
    bad((r) => (r.results[1].cycle_day_from = 0));
  });

  it('limitations that are not known codes', () => {
    bad((r) => (r.limitations = ['MADE_UP']));
  });
});

describe('the pattern finding output', () => {
  const validated = (name: string, kind?: string) => {
    const s = scenario(name);
    const all = validatePatternsResponse(s.patterns, s.sent);
    return kind ? { ...all, results: all.results.filter((r) => r.kind === kind) } : all;
  };

  it('has one finding type per pattern kind', () => {
    expect(Object.values(PATTERN_FINDING_TYPES).sort()).toEqual(['RECURRING_LONG_CYCLES', 'RECURRING_SHORT_CYCLES', 'RECURRING_SPOTTING_TIMING']);
    expect(createCyclePatternsAnalysis({} as never).findingTypes).toEqual(Object.keys(PATTERN_FINDING_TYPES));
  });

  it('turns a present pattern into a result with its evidence and parameters, with no coverage claim', () => {
    const out = toPatternOutput(validated('recurring-long-cycles'), 'recurring-long-cycles');
    expect(out.outcome).toBe('RESULT');
    if (out.outcome !== 'RESULT') return;
    expect(out.result).toMatchObject({ kind: 'RECURRING_LONG_CYCLES', present: true, occurrences: 3, parameters: { window_cycles: 8, min_occurrences: 3, spotting_min_cycles: 4 } });
    expect(out.limitations[0]).toBe(PATTERN_LIMITATION);
    expect(out.uncertainty).toEqual({ basis: 'DESCRIPTIVE_PERSONAL_RELATIVE', coverageClaimed: false });
    expect((out.result as { evidenceRecordIds: string[] }).evidenceRecordIds.length).toBeGreaterThan(0);
  });

  it('records an assessed absence as a result with present false, and too little history as insufficient data', () => {
    const absent = toPatternOutput(validated('steady-ten-cycles'), 'recurring-short-cycles');
    expect(absent.outcome === 'RESULT' && (absent.result as { present: boolean }).present).toBe(false);
    const thin = toPatternOutput(validated('two-cycles'), 'recurring-long-cycles');
    expect(thin).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], uncertainty: { level: 'NOT_ESTIMATED' } });
  });

  it('refuses a finding type it does not know', () => {
    expect(() => toPatternOutput(validated('steady-ten-cycles'), 'something-else')).toThrow(/Unknown pattern finding type/);
  });
});


describe('gaps found by mutation checks (stage E)', () => {
  const analyticsBase = () => scenario('steady-ten-cycles');
  const patternsBase = () => scenario('recurring-long-cycles');

  it('accepts a one-character identifier and drops rows that have no identifier or no date, for both kinds', () => {
    const kept = body(buildAnalyticsRequest(rows([cycle(0, { id: 'a' })], [observation(1, { id: 'b', cycleRecordId: 'a' })]), '2026-06-01', { kind: 'ANALYTICS' }));
    expect(kept.cycle_history.map((r: { id: string }) => r.id)).toEqual(['a']);
    expect(kept.observations.map((r: { id: string }) => r.id)).toEqual(['b']);
    for (const kind of ['ANALYTICS', 'PATTERNS'] as const) {
      const sent = body(buildAnalyticsRequest(rows([cycle(0)], [observation(1, { id: '' }), observation(2, { observedOn: null }), observation(3)]), '2026-06-01', { kind }));
      expect(sent.observations.map((r: { id: string }) => r.id)).toEqual(['o00003']);
    }
  });

  it('refuses a variability rule with two keys when they are not the two agreed ones', () => {
    expect(parseVariabilityRule({ window_cycles: 6, other: 7 })).toBeNull();
    expect(parseVariabilityRule({ other: 6, max_range_days: 7 })).toBeNull();
    expect(parseVariabilityRule({ other: 6, another: 7 })).toBeNull();
  });

  it('allows an engine name of exactly 100 characters and no more', () => {
    const exact = structuredClone(analyticsBase().analytics);
    exact.algorithm_version = `reproductive-analytics-engine${'x'.repeat(100 - 'reproductive-analytics-engine'.length)}`;
    expect(exact.algorithm_version).toHaveLength(100);
    expect(validateAnalyticsResponse(exact, analyticsBase().sent).engineVersion).toHaveLength(100);
    exact.algorithm_version += 'x';
    expect(() => validateAnalyticsResponse(exact, analyticsBase().sent)).toThrow(IntelligenceResponseError);
  });

  it('accepts the smallest real values the ranges are meant to allow', () => {
    const response = structuredClone(analyticsBase().analytics);
    Object.assign(response.history[0], { period_length_days: 1, interval_to_next_days: 1 });
    Object.assign(response.variability[0], { minimum_days: 1, maximum_days: 1 });
    expect(() => validateAnalyticsResponse(response, analyticsBase().sent)).not.toThrow();
    const patterns = structuredClone(patternsBase().patterns);
    Object.assign(patterns.results[2], { cycle_day_from: 1, cycle_day_to: 5 });
    expect(() => validatePatternsResponse(patterns, patternsBase().sent)).not.toThrow();
  });

  it('refuses a missing variability flag with its own error, not a crash', () => {
    const response = structuredClone(analyticsBase().analytics);
    response.variability_flag = null;
    expect(() => validateAnalyticsResponse(response, analyticsBase().sent)).toThrow(IntelligenceResponseError);
    delete response.variability_flag;
    expect(() => validateAnalyticsResponse(response, analyticsBase().sent)).toThrow(IntelligenceResponseError);
  });

  it('keeps a trend direction only up to its own alpha, exactly, and refuses a p-value above 1', () => {
    const rising = scenario('lengthening-eight');
    const response = structuredClone(rising.analytics);
    response.trends[0].p_value = response.trends[0].alpha;                       // exactly at alpha is still supported
    expect(validateAnalyticsResponse(response, rising.sent).trends[0].direction).toBe('LENGTHENING');
    response.trends[0].p_value = 1.5;
    expect(() => validateAnalyticsResponse(response, rising.sent)).toThrow(IntelligenceResponseError);
    const flat = structuredClone(scenario('noisy-no-trend').analytics);
    flat.trends[0].p_value = 1.5;
    expect(() => validateAnalyticsResponse(flat, scenario('noisy-no-trend').sent)).toThrow(IntelligenceResponseError);
  });

  it('accepts a generated analysis with nothing sent and nothing returned, which the engine never produces but the contract does not forbid', () => {
    const none = scenario('no-history');
    const response = structuredClone(none.analytics);
    response.status = 'GENERATED';
    expect(() => validateAnalyticsResponse(response, none.sent)).not.toThrow();
  });
});
