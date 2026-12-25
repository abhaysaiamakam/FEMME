import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import type { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRequestId, runWithRequestContext } from '../../../observability/request-context.js';
import { DocumentExtractionProcessor } from '../document-extraction.processor.js';
import {
  DOCUMENT_PROCESSING_JOB,
  type DocumentProcessingJobData,
} from '../document-processing.constants.js';

/** M0.5: request-ID propagation through BullMQ jobs to the intelligence service. */
type Internals = {
  beginProcessing: (id: string) => Promise<unknown>;
  callIntelligenceService: (context: unknown) => Promise<unknown>;
  persistExtraction: () => Promise<boolean>;
};

const job = (data: DocumentProcessingJobData) =>
  ({
    id: 'job-1',
    name: DOCUMENT_PROCESSING_JOB,
    data,
    opts: { attempts: 5 },
    attemptsMade: 0,
  }) as Job<DocumentProcessingJobData>;

describe('DocumentExtractionProcessor correlation', () => {
  it('runs the job inside the originating request context', async () => {
    const processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, {} as never);
    const internal = processor as unknown as Internals;
    let seen: string | undefined;

    vi.spyOn(internal, 'beginProcessing').mockResolvedValue({ extractionId: 'extraction-1' });
    vi.spyOn(internal, 'callIntelligenceService').mockImplementation(async () => {
      seen = getRequestId();
      return {};
    });
    vi.spyOn(internal, 'persistExtraction').mockResolvedValue(true);

    await processor.process(job({ extractionId: 'extraction-1', correlationId: 'req-job-00001' }));

    expect(seen).toBe('req-job-00001');
  });

  it('ignores an invalid correlation ID from job data', async () => {
    const processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, {} as never);
    const internal = processor as unknown as Internals;
    let seen: string | undefined = 'unset';

    vi.spyOn(internal, 'beginProcessing').mockResolvedValue({ extractionId: 'extraction-1' });
    vi.spyOn(internal, 'callIntelligenceService').mockImplementation(async () => {
      seen = getRequestId();
      return {};
    });
    vi.spyOn(internal, 'persistExtraction').mockResolvedValue(true);

    await processor.process(job({ extractionId: 'extraction-1', correlationId: 'x\ny' }));

    expect(seen).toBeUndefined();
  });

  describe('outgoing intelligence request headers', () => {
    const bytes = Buffer.from('%PDF-1.7 synthetic');
    const context = {
      extractionId: 'extraction-1',
      documentId: 'document-1',
      storageKey: 'documents/synthetic.pdf',
      mimeType: 'application/pdf',
      checksum: createHash('sha256').update(bytes).digest('hex'),
    };
    let capturedHeaders: Record<string, string> | undefined;

    beforeEach(() => {
      process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:8010';
      process.env.FEMME_INTELLIGENCE_TOKEN = 'synthetic-service-token';
      capturedHeaders = undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: URL, init: RequestInit) => {
          capturedHeaders = init.headers as Record<string, string>;
          return new Response(null, { status: 503 });
        }),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const call = () => {
      const storage = { openReadStream: vi.fn(async () => Readable.from([bytes])) };
      const processor = new DocumentExtractionProcessor(
        {} as never,
        {} as never,
        {} as never,
        storage as never,
      );
      return (processor as unknown as Internals).callIntelligenceService(context);
    };

    it('sends X-Request-ID when a request context is active', async () => {
      await expect(
        runWithRequestContext({ requestId: 'req-outbound-01' }, call),
      ).rejects.toThrow('INTELLIGENCE_SERVICE_UNAVAILABLE_503');

      expect(capturedHeaders?.['X-Request-ID']).toBe('req-outbound-01');
      expect(capturedHeaders?.['X-Femme-Service-Token']).toBe('synthetic-service-token');
    });

    it('omits X-Request-ID without a context', async () => {
      await expect(call()).rejects.toThrow('INTELLIGENCE_SERVICE_UNAVAILABLE_503');

      expect(capturedHeaders).toBeDefined();
      expect(capturedHeaders).not.toHaveProperty('X-Request-ID');
    });
  });
});
