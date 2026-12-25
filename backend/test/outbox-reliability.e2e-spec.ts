import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  DocumentOutboxStatus,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
} from '../src/generated/prisma/client.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { DOCUMENT_PROCESSING_QUEUE } from '../src/modules/document-processing/document-processing.constants.js';
import { DocumentProcessingService } from '../src/modules/document-processing/document-processing.service.js';
import { runWithRequestContext } from '../src/observability/request-context.js';
import { createTestApp } from './helpers/create-test-app.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

/**
 * M0.5 transactional-outbox reliability against real PostgreSQL, Redis,
 * BullMQ and the running dispatcher. Uses synthetic users and documents
 * (no files, no OCR): documents are ARCHIVED or lack consent so that the
 * worker finishes them without touching storage or the intelligence service.
 */
describe('Transactional outbox reliability (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let queue: Queue;
  const userIds: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    queue = app.get<Queue>(getQueueToken(DOCUMENT_PROCESSING_QUEUE));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    // Deleting the users cascades to documents, extractions and outbox rows.
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  async function createDocument(status: DocumentStatus) {
    const user = await prisma.user.create({
      data: {
        email: `outbox.${randomUUID()}@femme.test`,
        passwordHash: 'not-a-real-hash',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    userIds.push(user.id);

    return prisma.medicalDocument.create({
      data: {
        ...WORKFLOW_PROVENANCE.documentUpload,
        userId: user.id,
        type: DocumentType.LAB_REPORT,
        status,
        originalFilename: 'synthetic.pdf',
        mimeType: 'application/pdf',
        fileSize: BigInt(16),
        storageKey: `e2e-outbox/${randomUUID()}.pdf`,
      },
    });
  }

  async function waitForOutbox(
    extractionId: string,
    predicate: (row: { status: DocumentOutboxStatus; attempts: number }) => boolean,
    timeoutMs = 20_000,
  ) {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const row = await prisma.documentProcessingOutbox.findUnique({ where: { extractionId } });

      if (row && predicate(row)) {
        return row;
      }

      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    throw new Error(`Outbox event for ${extractionId} did not reach the expected state`);
  }

  it('rolls back the extraction, outbox event and document update together', async () => {
    const document = await createDocument(DocumentStatus.UPLOADED);
    const accessControl = app.get(AccessControlService);
    const auditService = app.get(AuditService);
    const processing = app.get(DocumentProcessingService);

    vi.spyOn(accessControl, 'authorize').mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });
    vi.spyOn(auditService, 'record').mockRejectedValue(new Error('AUDIT_WRITE_FAILED'));

    await expect(
      processing.requestProcessing(document.userId, document.id),
    ).rejects.toThrow('AUDIT_WRITE_FAILED');

    const [extractions, outbox, reloaded] = await Promise.all([
      prisma.documentExtraction.count({ where: { documentId: document.id } }),
      prisma.documentProcessingOutbox.count({ where: { extraction: { documentId: document.id } } }),
      prisma.medicalDocument.findUniqueOrThrow({ where: { id: document.id } }),
    ]);

    expect(extractions).toBe(0);
    expect(outbox).toBe(0);
    expect(reloaded.status).toBe(DocumentStatus.UPLOADED);
  });

  it('commits the outbox event with the request correlation ID and publishes it', async () => {
    const document = await createDocument(DocumentStatus.UPLOADED);
    const accessControl = app.get(AccessControlService);
    const processing = app.get(DocumentProcessingService);

    const authorize = vi.spyOn(accessControl, 'authorize').mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    const result = await runWithRequestContext({ requestId: 'req-outbox-commit-01' }, () =>
      processing.requestProcessing(document.userId, document.id),
    );
    authorize.mockRestore();

    const created = await prisma.documentProcessingOutbox.findUniqueOrThrow({
      where: { extractionId: result.extractionId },
    });
    expect(created.correlationId).toBe('req-outbox-commit-01');

    const published = await waitForOutbox(
      result.extractionId,
      (row) => row.status === DocumentOutboxStatus.PUBLISHED,
    );
    expect(published.attempts).toBe(1);

    const job = await queue.getJob(`document-extraction-${result.extractionId}`);
    expect(job?.data).toEqual({
      extractionId: result.extractionId,
      correlationId: 'req-outbox-commit-01',
    });
  });

  it('recovers an event whose dispatcher crashed mid-claim (expired lease)', async () => {
    const document = await createDocument(DocumentStatus.ARCHIVED);
    const extraction = await prisma.documentExtraction.create({
      data: { documentId: document.id, status: ExtractionStatus.PENDING },
    });

    await prisma.documentProcessingOutbox.create({
      data: {
        extractionId: extraction.id,
        status: DocumentOutboxStatus.PROCESSING,
        attempts: 1,
        lockedAt: new Date(Date.now() - 10 * 60 * 1_000),
        lockToken: 'crashed-dispatcher-token',
        correlationId: 'req-lease-recover-1',
      },
    });

    const recovered = await waitForOutbox(
      extraction.id,
      (row) => row.status === DocumentOutboxStatus.PUBLISHED,
    );

    expect(recovered.attempts).toBe(2);
    expect(recovered.lockToken).toBeNull();

    const job = await queue.getJob(`document-extraction-${extraction.id}`);
    expect(job?.data).toEqual({ extractionId: extraction.id, correlationId: 'req-lease-recover-1' });
  });

  it('redelivery after a crash between enqueue and acknowledgement creates no duplicate work', async () => {
    const document = await createDocument(DocumentStatus.ARCHIVED);
    const extraction = await prisma.documentExtraction.create({
      data: { documentId: document.id, status: ExtractionStatus.PENDING },
    });
    await prisma.documentProcessingOutbox.create({ data: { extractionId: extraction.id } });

    await waitForOutbox(extraction.id, (row) => row.status === DocumentOutboxStatus.PUBLISHED);

    const jobId = `document-extraction-${extraction.id}`;
    const firstJob = await queue.getJob(jobId);
    expect(firstJob).toBeDefined();

    // Wait until the worker has finished the first delivery.
    const deadline = Date.now() + 20_000;
    let processed = await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extraction.id } });
    while (processed.status !== ExtractionStatus.FAILED && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      processed = await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extraction.id } });
    }
    expect(processed.status).toBe(ExtractionStatus.FAILED);
    expect(processed.failureReason).toBe('DOCUMENT_ARCHIVED');
    const firstUpdatedAt = processed.updatedAt.getTime();

    // Simulate a dispatcher that enqueued the job but crashed before marking
    // the event PUBLISHED: the event becomes eligible again.
    await prisma.documentProcessingOutbox.update({
      where: { extractionId: extraction.id },
      data: { status: DocumentOutboxStatus.PENDING, publishedAt: null, availableAt: new Date() },
    });

    const redelivered = await waitForOutbox(
      extraction.id,
      (row) => row.status === DocumentOutboxStatus.PUBLISHED && row.attempts === 2,
    );
    expect(redelivered.attempts).toBe(2);

    // BullMQ deduplicates by job ID: still the original job.
    const secondJob = await queue.getJob(jobId);
    expect(secondJob?.id).toBe(firstJob?.id);
    expect(secondJob?.timestamp).toBe(firstJob?.timestamp);

    // The extraction was not processed a second time.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const after = await prisma.documentExtraction.findUniqueOrThrow({ where: { id: extraction.id } });
    expect(after.status).toBe(ExtractionStatus.FAILED);
    expect(after.updatedAt.getTime()).toBe(firstUpdatedAt);
  }, 60_000);
});
