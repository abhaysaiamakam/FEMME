import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { AnalysisRunInput, CollectContext, JsonObject, ProjectedFinding } from '../../findings/analysis-definition.js';
import { AnalysisRegistry } from '../../findings/analysis-registry.js';
import { FERTILITY_CONTRACT_FIXTURES, FERTILITY_ANALYSIS_KEY, createFertilityAnalysis, projectFertility } from '../fertility-estimate.analysis.js';
import { FERTILITY_PARAMETER_NAMES, FERTILITY_RULE_KEY, FertilityRuleParametersError, parseFertilityParameters } from '../fertility-parameters.js';
import { OBSERVATION_COLUMNS, OBSERVATION_LOOKBACK_DAYS, buildFertilityRequest } from '../fertility-request.js';
import { validateFertilityResponse } from '../fertility-response.js';
import { IntelligenceResponseError } from '../validation-helpers.js';
import { FertilityRegistrar } from '../reproductive-analysis.module.js';

const CONTRACT = join(import.meta.dirname, '../../../../../contracts/intelligence');
const fixture = (name: string) => {
  const raw = readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.request.json`));
  const request = JSON.parse(raw.toString('utf8')) as { analysis_date: string; cycle_history: Array<{ id: string }>; observations: Array<{ id: string }>; fertility: Record<string, number> };
  const response = JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.response.json`), 'utf8')) as Record<string, any>;
  const recordIds = [...request.cycle_history.map((r) => r.id), ...request.observations.map((o) => o.id)];
  return { raw, request, response, sent: { raw, analysisDate: request.analysis_date, recordIds } };
};
/** SYNTHETIC test parameters, taken from the shared fixtures; not a rule and not guidance. */
const SYNTHETIC: JsonObject = fixture('fertility-calendar-only').request.fertility;

describe('fertility rule parameters (REP-040: numbers belong to a rule)', () => {
  it('accepts exactly the agreed parameters, each a number, and nothing else', () => {
    expect(parseFertilityParameters(SYNTHETIC)).toEqual(SYNTHETIC);
    expect(Object.keys(SYNTHETIC).sort()).toEqual([...FERTILITY_PARAMETER_NAMES].sort());
  });

  it('refuses a missing, non-numeric, extra or absent parameter set with a clear error', () => {
    for (const name of FERTILITY_PARAMETER_NAMES) {
      const { [name]: _, ...rest } = SYNTHETIC as Record<string, number>;
      expect(() => parseFertilityParameters(rest), name).toThrow(FertilityRuleParametersError);
      expect(() => parseFertilityParameters({ ...SYNTHETIC, [name]: '14' }), name).toThrow(FertilityRuleParametersError);
      expect(() => parseFertilityParameters({ ...SYNTHETIC, [name]: null }), name).toThrow(FertilityRuleParametersError);
    }
    expect(() => parseFertilityParameters({ ...SYNTHETIC, typical_luteal_days: 14 })).toThrow(/does not use/);
    for (const bad of [undefined, null, 5, 'x', [1, 2]]) expect(() => parseFertilityParameters(bad as never)).toThrow(FertilityRuleParametersError);
    expect(() => parseFertilityParameters([] as never)).toThrow(/no parameter object/);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => parseFertilityParameters({ ...SYNTHETIC, luteal_phase_days: bad } as never)).toThrow(/missing or not a number/);
    }
  });
});

describe('the fertility request and response (REP-040)', () => {
  const input = (over: Partial<AnalysisRunInput> = {}): AnalysisRunInput => ({
    evaluationDate: '2026-06-01', findingType: 'ovulation-estimate', subjectKey: '',
    rules: [{ key: FERTILITY_RULE_KEY, version: 1, kind: 'CALCULATION_METHOD', definitionSha256: 'a'.repeat(64), parameters: SYNTHETIC }],
    records: [], tables: [], ...over,
  });
  const table = (name: 'CycleRecord' | 'ReproductiveObservation', rows: JsonObject[]) => ({ table: name, fingerprint: 'a'.repeat(32), rows });

  it('adds recent observations and the rule\'s parameters to the next-period request, and never notes', () => {
    const built = buildFertilityRequest(input({
      tables: [
        table('CycleRecord', [{ id: 'c1', periodStart: '2026-05-10', periodEnd: null, bleedingIntensity: null, source: 'USER_ENTERED', verification: 'USER_CONFIRMED' }]),
        table('ReproductiveObservation', [
          { id: 'o1', type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-05-12', valueCode: null, numericValue: 36.45, temperatureUnit: 'CELSIUS', source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', notes: 'SENTINEL' },
          { id: 'old', type: 'BASAL_BODY_TEMPERATURE', observedOn: '2024-01-01', numericValue: 36.4, temperatureUnit: 'CELSIUS', source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED' },
          { id: 'future', type: 'OVULATION_TEST', observedOn: '2026-06-02', valueCode: 'POSITIVE', source: 'USER_ENTERED', verification: 'UNVERIFIED' },
          { id: 'lh', type: 'OVULATION_TEST', observedOn: '2026-05-20', valueCode: 'POSITIVE', source: 'USER_ENTERED', verification: 'UNVERIFIED' },
        ]),
      ],
    }));
    const body = JSON.parse(built.body.toString('utf8')) as Record<string, any>;
    expect(body.fertility).toEqual(SYNTHETIC);
    expect(body.observations.map((o: { id: string }) => o.id)).toEqual(['o1', 'lh']);          // the old one and a future one are left out
    expect(body.observations[0]).toEqual({ id: 'o1', type: 'BASAL_BODY_TEMPERATURE', observed_on: '2026-05-12', numeric_value: 36.45, temperature_unit: 'CELSIUS', source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED' });
    expect(built.body.toString('utf8')).not.toContain('SENTINEL');
    expect(body.observations[1]).toEqual({ id: 'lh', type: 'OVULATION_TEST', observed_on: '2026-05-20', value_code: 'POSITIVE', source: 'USER_ENTERED', verification: 'UNVERIFIED' });
    expect(built.recordIds).toEqual(['c1', 'o1', 'lh']);
    expect(OBSERVATION_COLUMNS).not.toContain('notes');
    expect(OBSERVATION_LOOKBACK_DAYS).toBe(400);
  });

  it('keeps the newest 5000 observations when there are more, in date order', () => {
    const day = (n: number) => new Date(Date.UTC(2026, 4, 1) + (n % 28) * 86_400_000).toISOString().slice(0, 10);
    const rows = Array.from({ length: 5003 }, (_, n) => ({ id: `o${String(n).padStart(5, '0')}`, type: 'BASAL_BODY_TEMPERATURE', observedOn: day(0), numericValue: 36.4, temperatureUnit: 'CELSIUS', source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED' }));
    const body = JSON.parse(buildFertilityRequest(input({ tables: [table('ReproductiveObservation', rows)] })).body.toString('utf8')) as { observations: Array<{ id: string }> };
    expect(body.observations).toHaveLength(5000);
    expect(body.observations[0].id).toBe('o00003');
    expect(body.observations[4999].id).toBe('o05002');
  });

  it('refuses to build a request when the pinned rule has no usable parameters', () => {
    expect(() => buildFertilityRequest(input({ rules: [] }))).toThrow(FertilityRuleParametersError);
    expect(() => buildFertilityRequest(input({ rules: [{ key: FERTILITY_RULE_KEY, version: 1, kind: 'CALCULATION_METHOD', definitionSha256: 'a'.repeat(64), parameters: { luteal_phase_days: 14 } }] }))).toThrow(FertilityRuleParametersError);
  });

  it.each(FERTILITY_CONTRACT_FIXTURES)('accepts the service\'s real answer for %s', (name) => {
    const { response, sent } = fixture(name);
    const output = validateFertilityResponse(response, sent);
    if (response.status === 'GENERATED') {
      expect(output.outcome).toBe('RESULT');
      if (output.outcome === 'RESULT') {
        expect(output.result.disclaimers).toEqual(['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION']);
        expect(output.uncertainty).toEqual({ calibrationBasis: 'RULE_SPREAD', coverageClaimed: false });
        expect(output.limitations.length).toBeGreaterThan(0);
      }
    } else {
      expect(output.outcome).toBe('INSUFFICIENT_DATA');
    }
  });

  it('maps "no ovulation evidence" to the missing-input reason and pregnancy to not applicable', () => {
    const withheld = fixture('fertility-withheld');
    expect(validateFertilityResponse(withheld.response, withheld.sent)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['MISSING_REQUIRED_INPUT'] });
    const pregnancy = fixture('fertility-pregnancy');
    expect(validateFertilityResponse(pregnancy.response, pregnancy.sent)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['RULE_NOT_APPLICABLE'] });
  });

  describe('refuses a fertility answer that is not what the contract promises', () => {
    const base = () => fixture('fertility-temperature-shift');
    const bad = (mutate: (response: Record<string, any>) => void, sent = base().sent) => {
      const response = structuredClone(base().response);
      mutate(response);
      expect(() => validateFertilityResponse(response, sent)).toThrow(IntelligenceResponseError);
    };

    it('another request, the wrong engine, missing disclaimers, claimed coverage', () => {
      bad((r) => (r.request_sha256 = 'a'.repeat(64)));
      bad((r) => (r.schema_version = '2.0'));
      bad((r) => (r.algorithm_version = 'reproductive-engine-1.0.0'));
      bad((r) => (r.analyzed_on = '2020-01-01'));
      bad((r) => (r.disclaimers = ['NOT_CONTRACEPTION']));
      bad((r) => (r.predictions[0].confidence = 0.9));
      bad((r) => (r.predictions[0].intervals[0].level = 0.8));
      bad((r) => (r.predictions[0].calibration_basis = 'ROLLING_ORIGIN'));
      bad(() => undefined, { ...base().sent, raw: Buffer.from('{}') });
    });

    it('missing, repeated or inconsistent estimates', () => {
      bad((r) => r.predictions.pop());
      bad((r) => (r.predictions[1].type = 'OVULATION'));
      bad((r) => (r.predictions = [r.predictions[0], r.predictions[0], r.predictions[0]]));
      bad((r) => (r.predictions.find((p: any) => p.type === 'FERTILE_WINDOW_START').predicted_date = '2099-01-01'));
      bad((r) => (r.predictions[0].predicted_date = '2020-01-01'));
      bad((r) => (r.predictions[0].intervals = []));
      bad((r) => (r.predictions[0].intervals[0].lower = '2099-01-01'));
      bad((r) => (r.predictions.find((p: any) => p.type === 'FERTILE_WINDOW_END').predicted_date = '2000-01-01'));
    });

    const shifted = (days: number) => (r: Record<string, any>) => {
      const move = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
      for (const p of r.predictions) {
        p.predicted_date = move(p.predicted_date);
        p.intervals[0].lower = move(p.intervals[0].lower);
        p.intervals[0].upper = move(p.intervals[0].upper);
      }
    };
    const offsets = (r: Record<string, any>) => r.predictions.map((p: any) => (Date.parse(`${p.predicted_date}T00:00:00Z`) - Date.parse(`${r.analyzed_on}T00:00:00Z`)) / 86_400_000) as number[];

    it('estimates too far back or ahead, a band that is not one band around the estimate, empty or repeated evidence', () => {
      const earliest = Math.min(...offsets(base().response));
      const latest = Math.max(...offsets(base().response));
      expect(() => validateFertilityResponse((() => { const r = structuredClone(base().response); shifted(-90 - earliest)(r); return r; })(), base().sent)).not.toThrow();
      expect(() => validateFertilityResponse((() => { const r = structuredClone(base().response); shifted(120 - latest)(r); return r; })(), base().sent)).not.toThrow();
      bad((r) => shifted(-91 - earliest)(r));
      bad((r) => shifted(121 - latest)(r));
      bad((r) => r.predictions[0].intervals.push(structuredClone(r.predictions[0].intervals[0])));
      bad((r) => (r.predictions[0].intervals[0].upper = '2000-01-01'));
      bad((r) => (r.predictions[0].evidence_record_ids = []));
      const first = base().sent.recordIds[0];
      bad((r) => (r.predictions[0].evidence_record_ids = [first, first]));
    });

    it('missing disclaimers on an estimate, no explanation, no limitations, a window that does not surround ovulation', () => {
      bad((r) => (r.predictions[0].disclaimers = ['NOT_CONTRACEPTION']));
      bad((r) => (r.predictions[0].explanation = ''));
      bad((r) => { r.limitations = []; for (const p of r.predictions) p.limitations = []; });
      const widen = (r: Record<string, any>, type: string, date: string) => {
        const p = r.predictions.find((x: any) => x.type === type);
        p.predicted_date = date; p.intervals[0].lower = '2000-01-01'; p.intervals[0].upper = '2099-01-01';
      };
      const ovulation = (r: Record<string, any>) => r.predictions.find((x: any) => x.type === 'OVULATION').predicted_date as string;
      const plus = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
      bad((r) => widen(r, 'FERTILE_WINDOW_START', plus(ovulation(r), 1)));
      bad((r) => widen(r, 'FERTILE_WINDOW_END', plus(ovulation(r), -1)));
    });

    it('evidence not sent, unknown methods, weights that do not add up, a withheld answer with a prediction', () => {
      bad((r) => (r.predictions[0].evidence_record_ids = ['not-sent']));
      bad((r) => (r.predictions[0].model_contributions[0].model_id = 'fertility_magic'));
      bad((r) => (r.predictions[0].model_contributions[0].weight = 0.3));
      bad((r) => (r.abstention_reasons = ['NO_OVULATION_EVIDENCE']));
      const withheld = fixture('fertility-withheld');
      const silent = structuredClone(withheld.response);
      silent.abstention_reasons = [];
      expect(() => validateFertilityResponse(silent, withheld.sent)).toThrow(IntelligenceResponseError);
      const response = structuredClone(withheld.response);
      response.predictions = structuredClone(base().response.predictions);
      expect(() => validateFertilityResponse(response, withheld.sent)).toThrow(IntelligenceResponseError);
    });
  });
});

describe('the fertility analysis and its projection (REP-040, REP-041)', () => {
  it('validates as a service analysis pinned to the rule it was registered with, versioned by that rule', () => {
    const analysis = createFertilityAnalysis({ postJson: vi.fn() } as never, { key: FERTILITY_RULE_KEY, version: 3 });
    expect(() => AnalysisRegistry.validate(analysis)).not.toThrow();
    expect(analysis).toMatchObject({ key: FERTILITY_ANALYSIS_KEY, version: 3, rules: [{ key: FERTILITY_RULE_KEY, version: 3 }], runner: 'SERVICE', purpose: 'CYCLE_PREDICTION' });
  });

  it('reads cycles, pregnancy, contraception and observations with limited columns', async () => {
    const reads: Array<{ table: string; columns?: readonly string[] }> = [];
    const context = { readTable: vi.fn(async (table: string, options?: { columns?: readonly string[] }) => { reads.push({ table, columns: options?.columns }); return { table, fingerprint: '', rows: [] }; }), readRecord: vi.fn() };
    await createFertilityAnalysis({} as never, { key: FERTILITY_RULE_KEY, version: 1 }).collect(context as unknown as CollectContext, { findingType: 'ovulation-estimate', subjectKey: '' });
    expect(reads.map((r) => r.table)).toEqual(['CycleRecord', 'Pregnancy', 'ContraceptionPeriod', 'ReproductiveObservation']);
    expect(reads.flatMap((r) => r.columns ?? [])).not.toEqual(expect.arrayContaining(['notes']));
  });

  it('writes three finding-linked prediction rows, with no confidence', async () => {
    const create = vi.fn(async () => ({}));
    const result = {
      ovulation: { date: '2026-06-10', band: { lower: '2026-06-09', upper: '2026-06-11' } },
      fertileWindow: { start: { date: '2026-06-05', band: { lower: '2026-06-04', upper: '2026-06-06' } }, end: { date: '2026-06-11', band: { lower: '2026-06-10', upper: '2026-06-12' } } },
      engineVersion: 'reproductive-fertility-engine-1.0.0', evidenceRecordIds: ['c9', 't1'],
    };
    const finding: ProjectedFinding = { id: 'f1', userId: 'u1', findingType: 'ovulation-estimate', subjectKey: '', input: {} as never, output: { outcome: 'RESULT', result, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} } };
    await projectFertility({ cyclePrediction: { create } } as never, finding);
    const rows = create.mock.calls.map((call) => (call as unknown as [{ data: Record<string, any> }])[0].data);
    expect(rows.map((row) => row.type)).toEqual(['OVULATION', 'FERTILE_WINDOW_START', 'FERTILE_WINDOW_END']);
    expect(rows.map((row) => row.predictedDate.toISOString().slice(0, 10))).toEqual(['2026-06-10', '2026-06-05', '2026-06-11']);
    expect(rows.every((row) => row.confidence === null && row.findingId === 'f1' && row.cycleRecordId === 'c9' && row.source === 'SYSTEM_GENERATED')).toBe(true);
    create.mockClear();
    await projectFertility({ cyclePrediction: { create } } as never, { ...finding, output: { outcome: 'INSUFFICIENT_DATA', reasons: ['MISSING_REQUIRED_INPUT'], dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} } });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the registrar: fertility estimates exist only while an approved rule carries their parameters (REP-041)', () => {
  const rule = (over: Record<string, unknown> = {}) => ({ key: FERTILITY_RULE_KEY, kind: 'CALCULATION_METHOD', version: 2, parameters: SYNTHETIC, ...over });
  const make = (latestApproved: () => Promise<unknown>) => {
    const registered: unknown[] = [];
    const registry = { get: vi.fn(() => undefined), register: vi.fn((definition: unknown) => registered.push(definition)) };
    const registrar = new FertilityRegistrar(registry as never, { latestApproved } as never, {} as never);
    return { registrar, registry, registered };
  };

  it('is inactive, and registers nothing, while no rule is approved', async () => {
    const { registrar, registry } = make(async () => { throw new NotFoundException('Rule not found'); });
    expect(await registrar.refresh()).toEqual({ state: 'INACTIVE', reason: 'NO_APPROVED_RULE' });
    expect(registry.register).not.toHaveBeenCalled();
  });

  it('stays inactive for a rule of the wrong kind or with unusable parameters, without crashing', async () => {
    expect(await make(async () => rule({ kind: 'THRESHOLD' })).registrar.refresh()).toEqual({ state: 'INACTIVE', reason: 'WRONG_RULE_KIND' });
    expect(await make(async () => rule({ parameters: { luteal_phase_days: 14 } })).registrar.refresh()).toEqual({ state: 'INACTIVE', reason: 'INVALID_PARAMETERS' });
    expect(await make(async () => rule({ parameters: null })).registrar.refresh()).toEqual({ state: 'INACTIVE', reason: 'INVALID_PARAMETERS' });
  });

  it('registers the analysis pinned to the approved version, once, however often it is refreshed', async () => {
    const { registrar, registry, registered } = make(async () => rule());
    expect(await registrar.refresh()).toEqual({ state: 'ACTIVE', version: 2 });
    expect(registered).toHaveLength(1);
    expect(registered[0]).toMatchObject({ key: FERTILITY_ANALYSIS_KEY, version: 2, rules: [{ key: FERTILITY_RULE_KEY, version: 2 }] });
    registry.get.mockReturnValue(registered[0] as never);
    await registrar.refresh();
    expect(registry.register).toHaveBeenCalledTimes(1);
  });

  it('passes other errors on instead of hiding them', async () => {
    await expect(make(async () => { throw new Error('database down'); }).registrar.refresh()).rejects.toThrow('database down');
  });
});

describe('contraception and the fertility request (R-57)', () => {
  const rules = [{ key: FERTILITY_RULE_KEY, version: 1, kind: 'CALCULATION_METHOD' as const, definitionSha256: 'a'.repeat(64), parameters: SYNTHETIC }];
  const built = (rows: JsonObject[]) =>
    JSON.parse(
      buildFertilityRequest({ evaluationDate: '2026-06-15', findingType: 'ovulation-estimate', subjectKey: '', rules, records: [], tables: [{ table: 'ContraceptionPeriod', fingerprint: 'a'.repeat(32), rows }] }).body.toString('utf8'),
    ) as { context: Record<string, unknown> };
  const ended = (method: string, endedOn: string, endedPrecision = 'DAY') => ({ id: `${method}-${endedOn}`, method, startedOn: null, endedOn, endedPrecision });
  const since = (rows: JsonObject[]) => built(rows).context.hormonal_contraception_ended_on;

  it('sends the latest day a hormonal method can have ended, whatever the precision, and never a day still to come', () => {
    expect(since([ended('COMBINED_PILL', '2026-03-09')])).toBe('2026-03-09');
    expect(since([ended('IMPLANT', '2026-02-01', 'MONTH')])).toBe('2026-02-28');
    expect(since([ended('INJECTION', '2025-01-01', 'YEAR')])).toBe('2025-12-31');
    expect(since([ended('PATCH', '2026-06-01', 'MONTH')])).toBe('2026-06-14');
    expect(since([ended('VAGINAL_RING', '2026-01-05'), ended('HORMONAL_IUD', '2026-04-02'), ended('PROGESTOGEN_ONLY_PILL', '2025-11-20')])).toBe('2026-04-02');
  });

  it('says nothing for other methods, a method still active, or no record', () => {
    for (const rows of [
      [],
      [ended('COPPER_IUD', '2026-03-09'), ended('CONDOM', '2026-03-09'), ended('EMERGENCY', '2026-03-09'), ended('OTHER', '2026-03-09')],
      [{ id: 'now', method: 'COMBINED_PILL', startedOn: '2026-01-01', endedOn: null, endedPrecision: null }],
      [ended('COMBINED_PILL', '2026-06-15')],
    ]) {
      expect(built(rows).context).not.toHaveProperty('hormonal_contraception_ended_on');
    }
  });

  it('reads a withheld estimate under hormonal contraception as a rule that does not apply', () => {
    const { response, sent } = fixture('fertility-contraception');
    expect(validateFertilityResponse(response, sent)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', reasons: ['RULE_NOT_APPLICABLE'] });
  });

  it('reads how precise a stop date is, so that a month is not taken for its first day', async () => {
    const read: Array<{ table: string; columns: readonly string[] }> = [];
    const context = { readTable: async (table: string, options: { columns: readonly string[] }) => void read.push({ table, columns: options.columns }) };
    await createFertilityAnalysis({} as never, { key: FERTILITY_RULE_KEY, version: 1 }).collect!(context as unknown as CollectContext, {} as never);
    expect(read.find((item) => item.table === 'ContraceptionPeriod')?.columns).toEqual(expect.arrayContaining(['method', 'endedOn', 'endedPrecision']));
  });
});

