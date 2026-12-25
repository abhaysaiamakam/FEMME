import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { AnalysisRegistry } from '../../findings/analysis-registry.js';
import type { AnalysisRunInput, CollectContext, JsonObject, ProjectedFinding } from '../../findings/analysis-definition.js';
import { ANALYSIS_PATH, CONTRACT_FIXTURES, createCyclePredictionAnalysis, projectPrediction } from '../cycle-prediction.analysis.js';
import { IntelligenceResponseError } from '../reproductive-response.js';

const CONTRACT = join(import.meta.dirname, '../../../../../contracts/intelligence');

describe('the cycle-prediction analysis (M7.2)', () => {
  it('validates as a service analysis, declares no rule, and names fixtures that exist', () => {
    const analysis = createCyclePredictionAnalysis({ postJson: vi.fn() } as never);
    expect(() => AnalysisRegistry.validate(analysis)).not.toThrow();
    expect(analysis).toMatchObject({ key: 'cycle-prediction', version: 1, runner: 'SERVICE', purpose: 'CYCLE_PREDICTION', rules: [], contentClass: 'ANALYTICAL_OBSERVATION' });
    expect(analysis.scopes).toEqual(['REPRODUCTIVE_HEALTH', 'INTELLIGENCE_INSIGHTS']);
    for (const name of CONTRACT_FIXTURES) {
      expect(() => readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.request.json`))).not.toThrow();
      expect(() => readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.response.json`))).not.toThrow();
    }
  });

  it('matches the transport contract the service publishes', () => {
    const transport = JSON.parse(readFileSync(join(CONTRACT, 'reproductive-analysis.request.json'), 'utf8')) as { path: string; method: string; limits: { cycleRecords: number } };
    expect(ANALYSIS_PATH).toBe(transport.path);
    expect(transport.method).toBe('POST');
  });

  it('reads only the tables it needs, with only the columns it needs (no notes)', async () => {
    const reads: Array<{ table: string; columns?: readonly string[] }> = [];
    const context = { readTable: vi.fn(async (table: string, options?: { columns?: readonly string[] }) => { reads.push({ table, columns: options?.columns }); return { table, fingerprint: '', rows: [] }; }), readRecord: vi.fn() };
    await createCyclePredictionAnalysis({} as never).collect(context as unknown as CollectContext, { findingType: 'next-period', subjectKey: '' });
    expect(reads.map((read) => read.table)).toEqual(['CycleRecord', 'Pregnancy', 'ContraceptionPeriod']);
    expect(reads.flatMap((read) => read.columns ?? [])).not.toContain('cycleNotes');
    expect(reads.every((read) => read.columns && read.columns.length > 0)).toBe(true);
    expect(context.readRecord).not.toHaveBeenCalled();
  });

  it('sends the request through the client and returns only a validated output (a mismatched answer is refused)', async () => {
    const postJson = vi.fn(async () => ({ schema_version: '1.0' }));
    const analysis = createCyclePredictionAnalysis({ postJson } as never);
    const input: AnalysisRunInput = { evaluationDate: '2026-06-01', findingType: 'next-period', subjectKey: '', rules: [], records: [], tables: [] };
    await expect(analysis.runAsync(input)).rejects.toBeInstanceOf(IntelligenceResponseError);
    expect(postJson).toHaveBeenCalledWith(expect.objectContaining({ path: ANALYSIS_PATH, body: expect.any(Buffer) }));
  });

  describe('projection of a finding into a prediction row', () => {
    const result: JsonObject = {
      predictionType: 'NEXT_PERIOD', predictedDate: '2026-06-20', intervals: [{ level: 0.8, lower: '2026-06-18', upper: '2026-06-22' }, { level: 0.9, lower: '2026-06-17', upper: '2026-06-23' }],
      calibrationBasis: 'ROLLING_ORIGIN', observedCoverage: 0.8333, evidenceRecordIds: ['c1', 'c2'], engineVersion: 'reproductive-engine-1.0.0',
      contextFlags: [], disclaimers: ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'], explanation: 'x', modelContributions: [],
    };
    const finding = (output: ProjectedFinding['output']): ProjectedFinding => ({ id: 'f1', userId: 'u1', findingType: 'next-period', subjectKey: '', input: {} as never, output });

    it('writes one system-generated, finding-linked row from a result', async () => {
      const create = vi.fn(async () => ({}));
      await projectPrediction({ cyclePrediction: { create } } as never, finding({ outcome: 'RESULT', result, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} }));
      expect(create).toHaveBeenCalledOnce();
      const data = (create.mock.calls[0] as unknown as [{ data: Record<string, any> }])[0].data;
      expect(data).toMatchObject({ userId: 'u1', findingId: 'f1', type: 'NEXT_PERIOD', algorithmVersion: 'reproductive-engine-1.0.0', cycleRecordId: 'c2', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' });
      expect(data.predictedDate.toISOString()).toBe('2026-06-20T00:00:00.000Z');
      expect(String(data.confidence)).toBe('0.8333');
      expect(data.metadata.intervals).toHaveLength(2);
    });

    it('leaves the confidence empty when no coverage was observed, and writes nothing for a withheld outcome', async () => {
      const create = vi.fn(async () => ({}));
      await projectPrediction({ cyclePrediction: { create } } as never, finding({ outcome: 'RESULT', result: { ...result, observedCoverage: null }, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} }));
      expect((create.mock.calls[0] as unknown as [{ data: Record<string, any> }])[0].data.confidence).toBeNull();
      create.mockClear();
      await projectPrediction({ cyclePrediction: { create } } as never, finding({ outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} }));
      expect(create).not.toHaveBeenCalled();
    });
  });
});
