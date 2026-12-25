import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DocumentStatus,
  ExtractionStatus,
} from '../../../generated/prisma/client.js';

import { OUTBOX_MAX_DISPATCH_ATTEMPTS } from '../document-processing.constants.js';

import { DocumentOutboxDispatcherService } from '../document-outbox-dispatcher.service.js';

type DispatcherInternals = {
  dispatchSafely: () => Promise<void>;
  startDispatch: () => Promise<void>;
};

describe('DocumentOutboxDispatcherService', () => {
  let dispatcher: DocumentOutboxDispatcherService;
  let internal: DispatcherInternals;

  let tx: {
    documentProcessingOutbox: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    documentExtraction: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    medicalDocument: {
      update: ReturnType<typeof vi.fn>;
    };
  };

  let prisma: {
    $queryRaw: ReturnType<typeof vi.fn>;
    $transaction: ReturnType<typeof vi.fn>;
    documentProcessingOutbox: {
      updateMany: ReturnType<typeof vi.fn>;
    };
  };

  let queue: {
    add: ReturnType<typeof vi.fn>;
  };

  let auditService: {
    record: ReturnType<typeof vi.fn>;
  };

  const event = {
    id: 'outbox-1',
    extractionId: 'extraction-1',
    attempts: 1,
    lockToken: 'lock-token-1',
  };
  it('waits for an in-flight dispatch before shutting down', async () => {
    let resolveClaim!: (value: (typeof event)[]) => void;

    prisma.$queryRaw.mockImplementation(
      () =>
        new Promise<(typeof event)[]>((resolve) => {
          resolveClaim = resolve;
        }),
    );

    dispatcher.onModuleInit();

    let shutdownCompleted = false;

    const shutdown = dispatcher.onModuleDestroy().then(() => {
      shutdownCompleted = true;
    });

    await Promise.resolve();

    expect(shutdownCompleted).toBe(false);

    resolveClaim([]);

    await shutdown;

    expect(shutdownCompleted).toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it('does not start a new dispatch after shutdown begins', async () => {
    await dispatcher.onModuleDestroy();

    await internal.startDispatch();

    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  const extractionWithDocument = {
    id: 'extraction-1',
    documentId: 'document-1',
    status: ExtractionStatus.PROCESSING,
    document: {
      id: 'document-1',
      userId: 'owner-1',
      status: DocumentStatus.PROCESSING,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();

    tx = {
      documentProcessingOutbox: {
        updateMany: vi.fn().mockResolvedValue({
          count: 1,
        }),
      },

      documentExtraction: {
        findUnique: vi.fn().mockResolvedValue(extractionWithDocument),
        update: vi.fn().mockResolvedValue({}),
      },

      medicalDocument: {
        update: vi.fn().mockResolvedValue({}),
      },
    };

    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([event]),

      $transaction: vi.fn(
        async (callback: (transaction: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),

      documentProcessingOutbox: {
        updateMany: vi.fn().mockResolvedValue({
          count: 1,
        }),
      },
    };

    queue = {
      add: vi.fn().mockResolvedValue({
        id: 'document-extraction-extraction-1',
      }),
    };

    auditService = {
      record: vi.fn().mockResolvedValue({
        id: 'audit-1',
      }),
    };

    dispatcher = new DocumentOutboxDispatcherService(
      prisma as never,
      auditService as never,
      queue as never,
    );

    internal = dispatcher as unknown as DispatcherInternals;
  });

  it('pins the job options: 5 attempts, exponential backoff, failed jobs retained (OPS-003)', async () => {
    await internal.dispatchSafely();

    expect(queue.add).toHaveBeenCalledOnce();
    expect(queue.add.mock.calls[0][2]).toEqual({
      jobId: 'document-extraction-extraction-1',
      attempts: 5,
      backoff: { type: 'exponential', delay: 3_000 },
      removeOnComplete: 1_000,
      // The retained failed set is the dead-letter record (M0.5 decision D2).
      removeOnFail: 5_000,
    });
  });

  it('publishes a claimed outbox event to BullMQ', async () => {
    await internal.dispatchSafely();

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();

    expect(queue.add).toHaveBeenCalledWith(
      'process-document-extraction',
      {
        extractionId: 'extraction-1',
      },
      expect.objectContaining({
        jobId: 'document-extraction-extraction-1',
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 3_000,
        },
      }),
    );

    expect(prisma.documentProcessingOutbox.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'outbox-1',
        lockToken: 'lock-token-1',
        status: 'PROCESSING',
      },
      data: expect.objectContaining({
        status: 'PUBLISHED',
        lockToken: null,
        lockedAt: null,
        lastError: null,
      }),
    });
  });

  it('returns an outbox event to PENDING after a recoverable queue failure', async () => {
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));

    prisma.$queryRaw.mockResolvedValue([
      {
        ...event,
        attempts: 2,
      },
    ]);

    await internal.dispatchSafely();

    expect(tx.documentProcessingOutbox.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'outbox-1',
        lockToken: 'lock-token-1',
        status: 'PROCESSING',
      },
      data: expect.objectContaining({
        status: 'PENDING',
        lockToken: null,
        lockedAt: null,
        lastError: 'Error',
      }),
    });

    expect(tx.documentExtraction.update).not.toHaveBeenCalled();

    expect(tx.medicalDocument.update).not.toHaveBeenCalled();
  });

  it('marks extraction and document failed after terminal dispatch failure', async () => {
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));

    prisma.$queryRaw.mockResolvedValue([
      {
        ...event,
        attempts: OUTBOX_MAX_DISPATCH_ATTEMPTS,
      },
    ]);

    await internal.dispatchSafely();

    expect(tx.documentProcessingOutbox.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'outbox-1',
        lockToken: 'lock-token-1',
        status: 'PROCESSING',
      },
      data: expect.objectContaining({
        status: 'FAILED',
        lockToken: null,
        lockedAt: null,
      }),
    });

    expect(tx.documentExtraction.update).toHaveBeenCalledWith({
      where: {
        id: 'extraction-1',
      },
      data: {
        status: ExtractionStatus.FAILED,
        failureReason: 'DOCUMENT_QUEUE_DISPATCH_FAILED',
      },
    });

    expect(tx.medicalDocument.update).toHaveBeenCalledWith({
      where: {
        id: 'document-1',
      },
      data: {
        status: DocumentStatus.FAILED,
      },
    });

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'owner-1',
        resourceType: 'DOCUMENT_EXTRACTION',
        resourceId: 'extraction-1',
        metadata: expect.objectContaining({
          operation: 'document_queue_dispatch_failed',
          failureReason: 'DOCUMENT_QUEUE_DISPATCH_FAILED',
        }),
      }),
      tx,
    );
  });

  it('does not overwrite an extraction that has already reached a final state', async () => {
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));

    prisma.$queryRaw.mockResolvedValue([
      {
        ...event,
        attempts: OUTBOX_MAX_DISPATCH_ATTEMPTS,
      },
    ]);

    tx.documentExtraction.findUnique.mockResolvedValue({
      ...extractionWithDocument,
      status: ExtractionStatus.NEEDS_REVIEW,
    });

    await internal.dispatchSafely();

    expect(tx.documentExtraction.update).not.toHaveBeenCalled();

    expect(tx.medicalDocument.update).not.toHaveBeenCalled();
  });
});
