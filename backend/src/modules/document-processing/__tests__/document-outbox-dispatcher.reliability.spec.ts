import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../../../observability/json-logger.js';
import { getRequestId } from '../../../observability/request-context.js';
import { OUTBOX_MAX_DISPATCH_ATTEMPTS } from '../document-processing.constants.js';
import { DocumentOutboxDispatcherService } from '../document-outbox-dispatcher.service.js';

/**
 * M0.5 reliability and observability properties of the transactional outbox
 * relay. Complements document-outbox-dispatcher.service.spec.ts.
 */
type Internals = { dispatchSafely: () => Promise<void> };

interface Claimed {
  id: string;
  extractionId: string;
  attempts: number;
  lockToken: string;
  correlationId?: string | null;
}

describe('DocumentOutboxDispatcherService reliability', () => {
  let prisma: {
    $queryRaw: ReturnType<typeof vi.fn>;
    $transaction: ReturnType<typeof vi.fn>;
    documentProcessingOutbox: { updateMany: ReturnType<typeof vi.fn> };
  };
  let tx: {
    documentProcessingOutbox: { updateMany: ReturnType<typeof vi.fn> };
    documentExtraction: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    medicalDocument: { update: ReturnType<typeof vi.fn> };
  };
  let queue: { add: ReturnType<typeof vi.fn> };
  let internal: Internals;
  let logLines: Array<Record<string, unknown>>;

  const claimed = (overrides: Partial<Claimed> = {}): Claimed => ({
    id: 'outbox-1',
    extractionId: 'extraction-1',
    attempts: 1,
    lockToken: 'lock-token-secret-1',
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      documentProcessingOutbox: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      documentExtraction: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
      medicalDocument: { update: vi.fn() },
    };
    prisma = {
      $queryRaw: vi.fn().mockResolvedValue([claimed()]),
      $transaction: vi.fn(async (callback: (t: typeof tx) => Promise<unknown>) => callback(tx)),
      documentProcessingOutbox: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    queue = { add: vi.fn().mockResolvedValue({ id: 'job' }) };

    const dispatcher = new DocumentOutboxDispatcherService(
      prisma as never,
      { record: vi.fn() } as never,
      queue as never,
    );
    internal = dispatcher as unknown as Internals;

    logLines = [];
    Logger.overrideLogger(
      new JsonLogger({
        level: 'verbose',
        write: (line) => logLines.push(JSON.parse(line) as Record<string, unknown>),
      }),
    );
  });

  afterEach(() => {
    Logger.overrideLogger(true);
    vi.useRealTimers();
  });

  it('propagates a valid correlation ID into the job and the dispatch context', async () => {
    prisma.$queryRaw.mockResolvedValue([claimed({ correlationId: 'req-corr-0001' })]);
    let contextDuringAdd: string | undefined;
    queue.add.mockImplementation(async () => {
      contextDuringAdd = getRequestId();
      return { id: 'job' };
    });

    await internal.dispatchSafely();

    expect(queue.add).toHaveBeenCalledWith(
      'process-document-extraction',
      { extractionId: 'extraction-1', correlationId: 'req-corr-0001' },
      expect.objectContaining({ jobId: 'document-extraction-extraction-1' }),
    );
    expect(contextDuringAdd).toBe('req-corr-0001');
    expect(logLines.find((l) => l.msg === 'outbox event published')).toMatchObject({
      requestId: 'req-corr-0001',
      outboxId: 'outbox-1',
    });
  });

  it('omits an invalid stored correlation ID instead of trusting it', async () => {
    prisma.$queryRaw.mockResolvedValue([claimed({ correlationId: 'bad id\n{"x":1}' })]);

    await internal.dispatchSafely();

    expect(queue.add.mock.calls[0][1]).toEqual({ extractionId: 'extraction-1' });
  });

  it('uses the same deterministic job ID on every attempt (duplicate enqueue is idempotent)', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([claimed({ attempts: 1 })])
      .mockResolvedValueOnce([claimed({ attempts: 2, lockToken: 'lock-token-2' })]);

    await internal.dispatchSafely();
    await internal.dispatchSafely();

    const jobIds = queue.add.mock.calls.map((call) => (call[2] as { jobId: string }).jobId);
    expect(jobIds).toEqual(['document-extraction-extraction-1', 'document-extraction-extraction-1']);
  });

  it('backs off exponentially between retries, capped at 15 minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T12:00:00.000Z'));
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));

    const delays: number[] = [];

    for (const attempts of [1, 2, 3, 10, 11]) {
      prisma.$queryRaw.mockResolvedValueOnce([claimed({ attempts })]);
      tx.documentProcessingOutbox.updateMany.mockClear();

      await internal.dispatchSafely();

      const data = tx.documentProcessingOutbox.updateMany.mock.calls[0][0].data as {
        status: string;
        availableAt: Date;
      };
      expect(data.status).toBe('PENDING');
      delays.push(data.availableAt.getTime() - Date.now());
    }

    expect(delays).toEqual([2_000, 4_000, 8_000, 900_000, 900_000]);
  });

  it('marks the event FAILED on the final attempt and does not retry', async () => {
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));
    prisma.$queryRaw.mockResolvedValue([claimed({ attempts: OUTBOX_MAX_DISPATCH_ATTEMPTS })]);

    await internal.dispatchSafely();

    expect(tx.documentProcessingOutbox.updateMany.mock.calls[0][0].data).toMatchObject({
      status: 'FAILED',
    });
    expect(logLines.find((l) => l.msg === 'outbox event failed permanently')).toMatchObject({
      outboxId: 'outbox-1',
      terminal: true,
      attempts: OUTBOX_MAX_DISPATCH_ATTEMPTS,
    });
  });

  it('does not change state when the claim was lost to another dispatcher', async () => {
    // Enqueue succeeded, but another instance reclaimed the row (lease expired).
    prisma.documentProcessingOutbox.updateMany.mockResolvedValue({ count: 0 });
    tx.documentProcessingOutbox.updateMany.mockResolvedValue({ count: 0 });

    await internal.dispatchSafely();

    expect(queue.add).toHaveBeenCalledOnce();
    expect(tx.documentExtraction.update).not.toHaveBeenCalled();
    expect(tx.medicalDocument.update).not.toHaveBeenCalled();
  });

  it('isolates failures: one failing event does not block the rest of the batch', async () => {
    prisma.$queryRaw.mockResolvedValue([
      claimed({ id: 'outbox-a', extractionId: 'ext-a' }),
      claimed({ id: 'outbox-b', extractionId: 'ext-b', lockToken: 'lock-b' }),
    ]);
    queue.add.mockRejectedValueOnce(new Error('REDIS_TIMEOUT')).mockResolvedValueOnce({ id: 'job-b' });

    await internal.dispatchSafely();

    expect(queue.add).toHaveBeenCalledTimes(2);
    expect(prisma.documentProcessingOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'outbox-b' }) }),
    );
  });

  it('survives a database outage while polling and logs it without secrets', async () => {
    prisma.$queryRaw.mockRejectedValue(
      new Error('connect ECONNREFUSED postgresql://femme_app:pw-synthetic@localhost:5433/femme'),
    );

    await expect(internal.dispatchSafely()).resolves.toBeUndefined();

    const polling = logLines.find((l) => l.msg === 'Document-processing outbox polling failed');
    expect(polling?.level).toBe('error');
    expect(JSON.stringify(logLines)).not.toContain('pw-synthetic');
  });

  it('never logs lock tokens', async () => {
    queue.add.mockRejectedValue(new Error('REDIS_UNAVAILABLE'));

    await internal.dispatchSafely();

    expect(JSON.stringify(logLines)).not.toContain('lock-token-secret-1');
  });
});
