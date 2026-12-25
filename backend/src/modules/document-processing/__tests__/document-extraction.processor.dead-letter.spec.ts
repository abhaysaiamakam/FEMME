import type { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentExtractionProcessor } from '../document-extraction.processor.js';
import {
  DOCUMENT_PROCESSING_JOB,
  type DocumentProcessingJobData,
} from '../document-processing.constants.js';

/**
 * OPS-003 (M0.5 W3, decision D4 A): the worker `failed` event marks the
 * extraction FAILED when BullMQ gives up on a job the processor never saw
 * fail (a job that stalled more than `maxStalledCount` times). The behaviour
 * against real BullMQ, Redis and PostgreSQL is in `test/worker-chaos.e2e-spec.ts`.
 */
describe('DocumentExtractionProcessor dead-letter handler', () => {
  let processor: DocumentExtractionProcessor;
  let markFailed: ReturnType<typeof vi.fn>;

  function job(overrides: Partial<Job<DocumentProcessingJobData>> = {}): Job<DocumentProcessingJobData> {
    return {
      name: DOCUMENT_PROCESSING_JOB,
      data: { extractionId: 'extraction-1' },
      finishedOn: 1_700_000_000_000,
      failedReason: 'job stalled more than allowable limit',
      ...overrides,
    } as Job<DocumentProcessingJobData>;
  }

  beforeEach(() => {
    processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, {} as never);
    markFailed = vi.fn().mockResolvedValue(undefined);
    (processor as unknown as { markFailed: typeof markFailed }).markFailed = markFailed;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is registered for the worker failed event', () => {
    // The key @nestjs/bullmq's explorer reads (ON_WORKER_EVENT_METADATA).
    expect(Reflect.getMetadata('bullmq:worker_events_metadata', Object.getOwnPropertyDescriptor(DocumentExtractionProcessor.prototype, 'onJobFailed')?.value as object)).toEqual({
      eventName: 'failed',
    });
  });

  it('marks a stalled-out job FAILED with a stall reason', async () => {
    await processor.onJobFailed(job(), new Error('job stalled more than allowable limit'));

    expect(markFailed).toHaveBeenCalledExactlyOnceWith('extraction-1', 'DOCUMENT_PROCESSING_STALLED');
  });

  it('marks any other final failure FAILED with the generic reason', async () => {
    await processor.onJobFailed(job({ failedReason: 'INTELLIGENCE_SERVICE_UNAVAILABLE_503' }), new Error('INTELLIGENCE_SERVICE_UNAVAILABLE_503'));

    expect(markFailed).toHaveBeenCalledExactlyOnceWith('extraction-1', 'DOCUMENT_PROCESSING_FAILED');
  });

  it('ignores a failure BullMQ will retry (no finishedOn)', async () => {
    await processor.onJobFailed(job({ finishedOn: undefined }), new Error('INTELLIGENCE_SERVICE_UNAVAILABLE_503'));

    expect(markFailed).not.toHaveBeenCalled();
  });

  it('ignores missing jobs, other job names and jobs without an extraction', async () => {
    await processor.onJobFailed(undefined, new Error('x'));
    await processor.onJobFailed(job({ name: 'another-job' }), new Error('x'));
    await processor.onJobFailed(job({ data: {} as DocumentProcessingJobData }), new Error('x'));

    expect(markFailed).not.toHaveBeenCalled();
  });

  it('never rejects: a persistence failure is logged without the error text', async () => {
    markFailed.mockRejectedValue(new Error('connection lost: secret detail'));
    const logged = vi.spyOn((processor as unknown as { logger: { error: (m: unknown) => void } }).logger, 'error').mockImplementation(() => undefined);

    await expect(processor.onJobFailed(job(), new Error('job stalled more than allowable limit'))).resolves.toBeUndefined();

    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls[0])).not.toContain('secret detail');
  });
});
