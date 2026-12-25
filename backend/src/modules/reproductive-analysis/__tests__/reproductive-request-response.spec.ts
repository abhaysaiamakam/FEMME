import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { AnalysisRunInput, CollectedTable, JsonObject } from '../../findings/analysis-definition.js';
import { CONTRACT_FIXTURES } from '../cycle-prediction.analysis.js';
import { IntelligenceResponseError, validateReproductiveResponse } from '../reproductive-response.js';
import { MAX_CYCLE_RECORDS, buildReproductiveRequest } from '../reproductive-request.js';

const CONTRACT = join(import.meta.dirname, '../../../../../contracts/intelligence');
const fixture = (name: string) => {
  const raw = readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.request.json`));
  const request = JSON.parse(raw.toString('utf8')) as { analysis_date: string; cycle_history: Array<{ id: string }> };
  const response = JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.response.json`), 'utf8')) as Record<string, any>;
  return { raw, request, response, sent: { raw, analysisDate: request.analysis_date, cycleRecordIds: request.cycle_history.map((record) => record.id) } };
};

describe('response validation against the contract fixtures (M7.2)', () => {
  it.each(CONTRACT_FIXTURES)('accepts the service\'s real answer for %s and rebuilds it as a finding output', (name) => {
    const { response, sent } = fixture(name);
    const output = validateReproductiveResponse(response, sent);
    if (response.status === 'GENERATED') {
      expect(output.outcome).toBe('RESULT');
      if (output.outcome === 'RESULT') {
        expect(output.result.predictedDate).toBe(response.predictions[0].predicted_date);
        expect(output.limitations.length).toBeGreaterThan(0);
        expect(output.result.disclaimers).toEqual(['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION']);
      }
    } else {
      expect(output.outcome).toBe('INSUFFICIENT_DATA');
      if (output.outcome === 'INSUFFICIENT_DATA') {
        expect(output.reasons.length).toBeGreaterThan(0);
        expect(output.limitations.length).toBeGreaterThan(0);
      }
    }
  });

  it('maps the engine\'s reasons to the findings vocabulary and keeps the engine codes in the data-quality report', () => {
    const none = validateReproductiveResponse(fixture('too-little-history').response, fixture('too-little-history').sent);
    expect(none).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'] });
    expect((none as { dataQuality: JsonObject }).dataQuality.engineAbstentionReasons).toEqual(['INSUFFICIENT_INTERVALS']);
    const pregnancy = validateReproductiveResponse(fixture('pregnancy').response, fixture('pregnancy').sent);
    expect(pregnancy).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['RULE_NOT_APPLICABLE'] });
    const late = validateReproductiveResponse(fixture('steady-late-period').response, fixture('steady-late-period').sent);
    expect((late as { result: JsonObject }).result.contextFlags).toContain('PERIOD_OVERDUE');
  });

  describe('refuses an answer that is not the answer to this request, or not what the contract promises', () => {
    const base = () => fixture('steady-ten-cycles');
    const bad = (mutate: (response: Record<string, any>) => void, sent = base().sent) => {
      const response = structuredClone(base().response);
      mutate(response);
      expect(() => validateReproductiveResponse(response, sent)).toThrow(IntelligenceResponseError);
    };

    it('a different request, date or schema', () => {
      bad((r) => (r.request_sha256 = 'a'.repeat(64)));
      bad((r) => (r.request_sha256 = null));
      bad((r) => delete r.request_sha256);
      bad((r) => (r.analyzed_on = '2020-01-01'));
      bad((r) => (r.schema_version = '2.0'));
      bad(() => undefined, { ...base().sent, raw: Buffer.from('{"tampered":true}') });
      expect(() => validateReproductiveResponse(null, base().sent)).toThrow(IntelligenceResponseError);
      expect(() => validateReproductiveResponse([], base().sent)).toThrow(IntelligenceResponseError);
    });

    it('unknown or missing codes and the missing mandatory disclaimers', () => {
      bad((r) => (r.status = 'PROBABLY'));
      bad((r) => (r.context_flags = ['MAGIC']));
      bad((r) => (r.disclaimers = ['ESTIMATE_NOT_GUARANTEE']));
      bad((r) => (r.disclaimers = []));
      bad((r) => (r.predictions[0].disclaimers = ['NOT_CONTRACEPTION']));
      bad((r) => (r.predictions[0].calibration_basis = 'GUESSWORK'));
      bad((r) => (r.predictions[0].context_flags = ['SAFE_DAYS']));
    });

    it('implausible or inconsistent dates and intervals', () => {
      bad((r) => (r.predictions[0].predicted_date = '2020-01-01'));
      bad((r) => (r.predictions[0].predicted_date = '2099-01-01'));
      bad((r) => (r.predictions[0].predicted_date = '2026-02-30'));
      bad((r) => (r.predictions[0].intervals = [r.predictions[0].intervals[0]]));
      bad((r) => (r.predictions[0].intervals[0].level = 0.5));
      bad((r) => (r.predictions[0].intervals[0].lower = '2099-01-01'));
      bad((r) => (r.predictions[0].intervals[1].upper = r.predictions[0].intervals[0].lower));
      bad((r) => (r.predictions[0].intervals[0].lower = '2020-01-01'));
    });

    it('evidence the service was not given, weights that are not a distribution, and unbounded text', () => {
      bad((r) => (r.predictions[0].evidence_record_ids = ['not-sent']));
      bad((r) => (r.predictions[0].evidence_record_ids = []));
      bad((r) => r.predictions[0].evidence_record_ids.push(r.predictions[0].evidence_record_ids[0]));
      bad((r) => (r.predictions[0].model_contributions[0].weight = 0.2));
      bad((r) => (r.predictions[0].model_contributions = []));
      bad((r) => (r.predictions[0].confidence = 1.5));
      bad((r) => (r.predictions[0].explanation = 'x'.repeat(2_001)));
      bad((r) => (r.predictions[0].explanation = ''));
      bad((r) => (r.limitations = Array.from({ length: 51 }, () => 'x')));
      bad((r) => (r.predictions[0].limitations = ['text with \u0000 NUL']));
    });

    it('a withheld analysis that carries a prediction or gives no reason, and a generated one that gives a reason', () => {
      const withheld = fixture('too-little-history');
      const run = (mutate: (r: Record<string, any>) => void) => {
        const r = structuredClone(withheld.response);
        mutate(r);
        expect(() => validateReproductiveResponse(r, withheld.sent)).toThrow(IntelligenceResponseError);
      };
      run((r) => (r.abstention_reasons = []));
      run((r) => (r.predictions = structuredClone(base().response.predictions)));
      bad((r) => (r.abstention_reasons = ['STALE_HISTORY']));
      bad((r) => (r.predictions = []));
    });
  });

  it('stores only what it rebuilt from validated fields, never the raw answer', () => {
    const { response, sent } = fixture('steady-ten-cycles');
    const polluted = structuredClone(response);
    polluted.secret_note = 'SENTINEL';
    polluted.predictions[0].extra = 'SENTINEL';
    polluted.cycle_analysis.surprise = 'SENTINEL';
    expect(JSON.stringify(validateReproductiveResponse(polluted, sent))).not.toContain('SENTINEL');
  });
});

describe('the request the backend builds (M7.2)', () => {
  const table = (name: CollectedTable['table'], rows: JsonObject[]): CollectedTable => ({ table: name, fingerprint: 'a'.repeat(32), rows });
  const input = (over: Partial<AnalysisRunInput> = {}): AnalysisRunInput => ({
    evaluationDate: '2026-06-01', findingType: 'next-period', subjectKey: '', rules: [], records: [], tables: [], ...over,
  });
  const cycle = (id: string, start: string, extra: JsonObject = {}): JsonObject => ({ id, periodStart: start, periodEnd: null, bleedingIntensity: null, source: 'USER_ENTERED', verification: 'USER_CONFIRMED', ...extra });
  const body = (built: { body: Buffer }) => JSON.parse(built.body.toString('utf8')) as Record<string, any>;

  it('sends only what the engine needs, in the engine\'s field names and the order of the dates', () => {
    const built = buildReproductiveRequest(input({
      tables: [table('CycleRecord', [cycle('c2', '2026-05-01', { periodEnd: '2026-05-05', bleedingIntensity: 'LIGHT', cycleNotes: 'SENTINEL-NOTE' }), cycle('c1', '2026-04-03')])],
    }));
    const request = body(built);
    expect(request).toEqual({
      schema_version: '1.0',
      analysis_date: '2026-06-01',
      cycle_history: [
        { id: 'c1', period_start: '2026-04-03', source: 'USER_ENTERED', verification: 'USER_CONFIRMED' },
        { id: 'c2', period_start: '2026-05-01', period_end: '2026-05-05', bleeding_intensity: 'LIGHT', source: 'USER_ENTERED', verification: 'USER_CONFIRMED' },
      ],
      observations: [],
      context: { ongoing_pregnancy: false, active_contraception: [] },
    });
    expect(built.body.toString('utf8')).not.toContain('SENTINEL');
    expect(built.cycleRecordIds).toEqual(['c1', 'c2']);
  });

  it('is deterministic: the same records give the same bytes', () => {
    const rows = [cycle('c2', '2026-05-01'), cycle('c1', '2026-04-03')];
    const first = buildReproductiveRequest(input({ tables: [table('CycleRecord', rows)] }));
    const second = buildReproductiveRequest(input({ tables: [table('CycleRecord', [...rows].reverse())] }));
    expect(first.body.equals(second.body)).toBe(true);
  });

  it('keeps only the most recent records when there are more than the contract allows', () => {
    const rows = Array.from({ length: MAX_CYCLE_RECORDS + 20 }, (_, index) => cycle(`c${String(index).padStart(4, '0')}`, new Date(Date.UTC(2000, 0, 1 + index * 28)).toISOString().slice(0, 10)));
    const built = buildReproductiveRequest(input({ tables: [table('CycleRecord', rows)] }));
    expect(built.cycleRecordIds).toHaveLength(MAX_CYCLE_RECORDS);
    expect(built.cycleRecordIds[built.cycleRecordIds.length - 1]).toBe(`c${String(MAX_CYCLE_RECORDS + 19).padStart(4, '0')}`);
    expect(built.cycleRecordIds[0]).toBe('c0020');
  });

  it('reports an ongoing pregnancy and the contraception active on the analysis date, as codes', () => {
    const built = buildReproductiveRequest(input({
      tables: [
        table('Pregnancy', [{ id: 'p1', status: 'ENDED', startedOn: '2025-01-01', endedOn: '2025-09-01' }, { id: 'p2', status: 'ONGOING', startedOn: '2026-03-01', endedOn: null }]),
        table('ContraceptionPeriod', [
          { id: 'k1', method: 'COMBINED_PILL', startedOn: '2026-01-01', endedOn: null },
          { id: 'k2', method: 'IMPLANT', startedOn: '2024-01-01', endedOn: '2026-05-31' },     // ended the day before
          { id: 'k3', method: 'CONDOM', startedOn: null, endedOn: null },                        // no code of its own
          { id: 'k4', method: 'COPPER_IUD', startedOn: '2026-06-02', endedOn: null },            // starts tomorrow
        ]),
      ],
    }));
    expect(body(built).context).toEqual({ ongoing_pregnancy: true, active_contraception: ['COMBINED_PILL', 'OTHER'] });
  });

  it('ignores rows without an identifier or a start date instead of sending them', () => {
    const built = buildReproductiveRequest(input({ tables: [table('CycleRecord', [cycle('c1', '2026-04-03'), { id: 'x', periodStart: null }, { periodStart: '2026-01-01' }])] }));
    expect(built.cycleRecordIds).toEqual(['c1']);
  });
});
