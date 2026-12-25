
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { UnrecoverableError } from 'bullmq';

import type { Job } from 'bullmq';

import {
  DOCUMENT_PROCESSING_JOB,
} from '../document-processing.constants.js';

import type {
  DocumentProcessingJobData,
} from '../document-processing.constants.js';

import {
  DocumentExtractionProcessor,
} from '../document-extraction.processor.js';

type ProcessorInternals = {
  beginProcessing: (id: string) => Promise<unknown>;
  callIntelligenceService: (context: unknown) => Promise<unknown>;
  persistExtraction: (
    context: unknown,
    result: unknown,
  ) => Promise<boolean>;
  markFailed: (
    id: string,
    reason: string,
  ) => Promise<void>;
};

describe('DocumentExtractionProcessor', () => {
  let processor: DocumentExtractionProcessor;
  let internal: ProcessorInternals;

  const context = {
    extractionId: 'extraction-1',
    documentId: 'document-1',
    ownerId: 'owner-1',
    storageKey: 'documents/aa/private-file',
    checksum: 'a'.repeat(64),
    mimeType: 'application/pdf',
  };

  const extraction = {
    processingVersion: 'femme-local-doc-intelligence/0.1.0',
    confidence: null,
    extractedData: {
      pageCount: 1,
      pages: [],
      laboratoryResults: [],
      warnings: [],
    },
  };

  function makeJob(
    options?: {
      name?: string;
      data?: DocumentProcessingJobData;
      attempts?: number;
      attemptsMade?: number;
    },
  ): Job<DocumentProcessingJobData> {
    return {
      id: 'job-1',
      name: options?.name ?? DOCUMENT_PROCESSING_JOB,
      data: options?.data ?? {
        extractionId: 'extraction-1',
      },
      opts: {
        attempts: options?.attempts ?? 5,
      },
      attemptsMade: options?.attemptsMade ?? 0,
    } as Job<DocumentProcessingJobData>;
  }

  beforeEach(() => {
    vi.clearAllMocks();

    processor = new DocumentExtractionProcessor(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    internal = processor as unknown as ProcessorInternals;

    vi.spyOn(internal, 'beginProcessing')
      .mockResolvedValue(context);

    vi.spyOn(internal, 'callIntelligenceService')
      .mockResolvedValue(extraction);

    vi.spyOn(internal, 'persistExtraction')
      .mockResolvedValue(true);

    vi.spyOn(internal, 'markFailed')
      .mockResolvedValue(undefined);
  });

  it('persists a successfully processed document for patient review', async () => {
    const result = await processor.process(makeJob());

    expect(result).toEqual({
      extractionId: 'extraction-1',
      status: 'NEEDS_REVIEW',
    });

    expect(internal.beginProcessing)
      .toHaveBeenCalledWith('extraction-1');

    expect(internal.callIntelligenceService)
      .toHaveBeenCalledWith(context);

    expect(internal.persistExtraction)
      .toHaveBeenCalledWith(context, extraction);

    expect(internal.markFailed)
      .not.toHaveBeenCalled();
  });

  it('skips a duplicate or already-completed extraction', async () => {
    vi.spyOn(internal, 'beginProcessing')
      .mockResolvedValue(null);

    const result = await processor.process(makeJob());

    expect(result).toEqual({
      extractionId: 'extraction-1',
      skipped: true,
    });

    expect(internal.callIntelligenceService)
      .not.toHaveBeenCalled();

    expect(internal.persistExtraction)
      .not.toHaveBeenCalled();
  });

  it('skips persistence when the result is no longer eligible', async () => {
    vi.spyOn(internal, 'persistExtraction')
      .mockResolvedValue(false);

    const result = await processor.process(makeJob());

    expect(result).toEqual({
      extractionId: 'extraction-1',
      status: 'SKIPPED',
    });

    expect(internal.markFailed)
      .not.toHaveBeenCalled();
  });

  it('does not mark a retryable failure as terminal before the final attempt', async () => {
    vi.spyOn(internal, 'callIntelligenceService')
      .mockRejectedValue(
        new Error('INTELLIGENCE_SERVICE_UNAVAILABLE'),
      );

    await expect(
      processor.process(
        makeJob({
          attempts: 5,
          attemptsMade: 0,
        }),
      ),
    ).rejects.toThrow('INTELLIGENCE_SERVICE_UNAVAILABLE');

    expect(internal.markFailed)
      .not.toHaveBeenCalled();
  });

  it('marks the extraction failed after the final retryable failure', async () => {
    vi.spyOn(internal, 'callIntelligenceService')
      .mockRejectedValue(
        new Error('INTELLIGENCE_SERVICE_UNAVAILABLE'),
      );

    await expect(
      processor.process(
        makeJob({
          attempts: 5,
          attemptsMade: 4,
        }),
      ),
    ).rejects.toThrow('INTELLIGENCE_SERVICE_UNAVAILABLE');

    expect(internal.markFailed).toHaveBeenCalledWith(
      'extraction-1',
      'DOCUMENT_PROCESSING_FAILED',
    );
  });

  it('marks an unrecoverable validation failure immediately', async () => {
    vi.spyOn(internal, 'callIntelligenceService')
      .mockRejectedValue(
        new UnrecoverableError('INVALID_INTELLIGENCE_RESPONSE'),
      );

    await expect(
      processor.process(
        makeJob({
          attempts: 5,
          attemptsMade: 0,
        }),
      ),
    ).rejects.toThrow('INVALID_INTELLIGENCE_RESPONSE');

    expect(internal.markFailed).toHaveBeenCalledWith(
      'extraction-1',
      'DOCUMENT_EXTRACTION_VALIDATION_FAILED',
    );
  });

  it('handles a failure during the initial database and consent stage', async () => {
    vi.spyOn(internal, 'beginProcessing')
      .mockRejectedValue(
        new Error('DATABASE_UNAVAILABLE'),
      );

    await expect(
      processor.process(
        makeJob({
          attempts: 3,
          attemptsMade: 2,
        }),
      ),
    ).rejects.toThrow('DATABASE_UNAVAILABLE');

    expect(internal.markFailed).toHaveBeenCalledWith(
      'extraction-1',
      'DOCUMENT_PROCESSING_FAILED',
    );
  });

  it('rejects a job from an unexpected queue job name', async () => {
    await expect(
      processor.process(
        makeJob({
          name: 'unexpected-job',
        }),
      ),
    ).rejects.toThrow('INVALID_DOCUMENT_PROCESSING_JOB');

    expect(internal.beginProcessing)
      .not.toHaveBeenCalled();

    expect(internal.markFailed)
      .not.toHaveBeenCalled();
  });

  it('rejects a job without an extraction ID', async () => {
    await expect(
      processor.process(
        makeJob({
          data: {
            extractionId: '',
          },
        }),
      ),
    ).rejects.toThrow('INVALID_DOCUMENT_PROCESSING_JOB');

    expect(internal.beginProcessing)
      .not.toHaveBeenCalled();
  });
});
