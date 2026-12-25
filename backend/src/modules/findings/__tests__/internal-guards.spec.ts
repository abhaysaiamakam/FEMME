import { UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../../../database/prisma/prisma.service.js';
import { OutboxPublisherRegistry } from '../../outbox/outbox-publisher.registry.js';
import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput } from '../analysis-definition.js';
import { AnalysisRecalculationProcessor } from '../analysis-recalculation.processor.js';
import { FindingInputReader } from '../finding-input-reader.js';
import { FindingWriter } from '../finding-writer.service.js';
import { RecalculationPublisher } from '../recalculation.publisher.js';

const input: AnalysisRunInput = { evaluationDate: '2026-01-01', findingType: 'a-type', subjectKey: '', rules: [], records: [], tables: [] };
const output: AnalysisRunOutput = { outcome: 'RESULT', result: { v: 1 }, dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} };
const definition = { key: 'a', version: 1, contentClass: 'VALIDATED_CALCULATION', findingTypes: ['a-type'], rules: [{ key: 'rule-a', version: 1 }] } as unknown as AnalysisDefinition;

describe('internal guards of the findings store', () => {
  it('the writer refuses a finding whose pinned rules do not match the analysis declaration', async () => {
    const transaction = vi.fn();
    const writer = new FindingWriter({ $transaction: transaction } as unknown as PrismaService);
    const rule = { key: 'rule-a', version: 1, kind: 'X', definitionSha256: 'a'.repeat(64), parameters: {} };
    await expect(writer.write({ userId: 'u', definition, input: { ...input, rules: [rule] }, output, ruleVersionIds: [], generation: 0 })).rejects.toThrow(/declared rule must be resolved/);
    await expect(writer.write({ userId: 'u', definition, input, output, ruleVersionIds: ['v1'], generation: 0 })).rejects.toThrow(/declared rule must be resolved/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('the reader refuses a table that is not a finding input, before any query', async () => {
    const query = vi.fn();
    const reader = new FindingInputReader({ $queryRawUnsafe: query, $queryRaw: query } as unknown as PrismaService);
    await expect(reader.readRecord('u', 'User' as never, 'x')).rejects.toThrow(/Not a finding-input table/);
    await expect(reader.readTable('u', 'User' as never)).rejects.toThrow(/Not a finding-input table/);
    await expect(reader.readTable('u', 'HealthEvent"; DROP TABLE "User"; --' as never)).rejects.toThrow(/Not a finding-input table/);
    expect(query).not.toHaveBeenCalled();
  });

  it('the publisher queues one job per stale finding, with a job ID derived from the finding', async () => {
    const add = vi.fn(async () => undefined);
    const registry = new OutboxPublisherRegistry();
    const publisher = new RecalculationPublisher(registry, { add } as never);
    publisher.onModuleInit();
    expect(registry.types()).toEqual(['finding.stale', 'analysis.requested']);
    await publisher.publish({ id: 'o1', type: 'finding.stale', dedupeKey: 'f1', payload: { findingId: 'f1' }, correlationId: null, attempts: 1 });
    expect(add).toHaveBeenCalledWith('recalculate-finding', { findingId: 'f1' }, expect.objectContaining({ jobId: 'recalculate-f1', attempts: 5 }));
    await publisher.publishRequest({ id: 'o3', type: 'analysis.requested', dedupeKey: 'u1-cycle-prediction-202612061200', payload: { userId: 'u1', analysisKey: 'cycle-prediction' }, correlationId: null, attempts: 1 });
    expect(add).toHaveBeenLastCalledWith('compute-requested', { userId: 'u1', analysisKey: 'cycle-prediction' }, expect.objectContaining({ jobId: 'compute-u1-cycle-prediction-202612061200' }));
    await expect(publisher.publishRequest({ id: 'o4', type: 'analysis.requested', dedupeKey: 'k', payload: { userId: 'bad id', analysisKey: 'cycle-prediction' }, correlationId: null, attempts: 1 })).rejects.toThrow(TypeError);
    await expect(publisher.publish({ id: 'o2', type: 'finding.stale', dedupeKey: 'x', payload: { other: 'x' }, correlationId: null, attempts: 1 })).rejects.toThrow(TypeError);
  });

  it('the worker rejects any job that is not one finding identifier, without retrying', async () => {
    const recalculate = vi.fn(async () => ({ status: 'GONE' }));
    const worker = new AnalysisRecalculationProcessor({ recalculate } as never, { run: vi.fn() } as never, { count: vi.fn() } as never);
    const job = (data: unknown) => ({ id: 'j', data }) as never;
    for (const data of [null, {}, { findingId: 5 }, { findingId: '' }, { findingId: 'has space' }, { findingId: '../../etc' }, { findingId: { $ne: 1 } }, { findingId: 'x'.repeat(201) }]) {
      await expect(worker.process(job(data)), JSON.stringify(data)).rejects.toThrow(UnrecoverableError);
    }
    expect(recalculate).not.toHaveBeenCalled();
    await expect(worker.process(job({ findingId: 'f-1' }))).resolves.toEqual({ status: 'GONE' });
    recalculate.mockResolvedValueOnce({ status: 'ANALYSIS_NOT_REGISTERED' });
    await expect(worker.process(job({ findingId: 'f-2' }))).rejects.toThrow(UnrecoverableError);
  });
});
