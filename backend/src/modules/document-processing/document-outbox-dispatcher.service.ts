import { InjectQueue } from '@nestjs/bullmq';

import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

import type { Queue } from 'bullmq';

import { randomUUID } from 'node:crypto';

import {
  AuditAction,
  DocumentStatus,
  ExtractionStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import {
  isValidRequestId,
  runWithRequestContext,
} from '../../observability/request-context.js';
import { AuditService } from '../audit/audit.service.js';

import {
  DOCUMENT_PROCESSING_JOB,
  DOCUMENT_PROCESSING_QUEUE,
  OUTBOX_BATCH_SIZE,
  OUTBOX_DISPATCH_INTERVAL_MS,
  OUTBOX_LEASE_MS,
  OUTBOX_MAX_DISPATCH_ATTEMPTS,
} from './document-processing.constants.js';

interface ClaimedOutboxEvent {
  id: string;
  extractionId: string;
  attempts: number;
  lockToken: string;
  correlationId?: string | null;
}

@Injectable()
export class DocumentOutboxDispatcherService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(DocumentOutboxDispatcherService.name);
  private interval: ReturnType<typeof setInterval> | undefined;
  private dispatchInFlight: Promise<void> | undefined;
  private shuttingDown = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,

    @InjectQueue(DOCUMENT_PROCESSING_QUEUE)
    private readonly queue: Queue,
  ) {}

  onModuleInit(): void {
    void this.startDispatch();

    this.interval = setInterval(() => {
      void this.startDispatch();
    }, OUTBOX_DISPATCH_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;

    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }

    // Do not disconnect Prisma while a dispatcher operation is active.
    await this.dispatchInFlight;
  }
  /**
   * Atomically claims eligible outbox records.
   *
   * A single PostgreSQL UPDATE statement with a locking CTE
   * provides atomic claiming, so an interactive Prisma
   * transaction is unnecessary here.
   */
  private async claimBatch(): Promise<ClaimedOutboxEvent[]> {
    const lockToken = randomUUID();
    const leaseSeconds = Math.ceil(OUTBOX_LEASE_MS / 1000);

    return this.prisma.$queryRaw<ClaimedOutboxEvent[]>`
      WITH candidates AS (
        SELECT "id"
        FROM "DocumentProcessingOutbox"
        WHERE
          (
            "status" = 'PENDING'::"DocumentOutboxStatus"
            AND "availableAt" <= NOW()
          )
          OR
          (
            "status" = 'PROCESSING'::"DocumentOutboxStatus"
            AND "lockedAt" <= NOW() -
              (${leaseSeconds} * INTERVAL '1 second')
          )
        ORDER BY "availableAt" ASC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${OUTBOX_BATCH_SIZE}
      )
      UPDATE "DocumentProcessingOutbox" AS outbox
      SET
        "status" = 'PROCESSING'::"DocumentOutboxStatus",
        "attempts" = outbox."attempts" + 1,
        "lockedAt" = NOW(),
        "lockToken" = ${lockToken},
        "updatedAt" = NOW()
      FROM candidates
      WHERE outbox."id" = candidates."id"
      RETURNING
        outbox."id",
        outbox."extractionId",
        outbox."attempts",
        outbox."lockToken",
        outbox."correlationId"
    `;
  }

  private async markPublished(event: ClaimedOutboxEvent): Promise<void> {
    const result = await this.prisma.documentProcessingOutbox.updateMany({
      where: {
        id: event.id,
        lockToken: event.lockToken,
        status: 'PROCESSING',
      },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        lockedAt: null,
        lockToken: null,
        lastError: null,
      },
    });

    if (result.count !== 1) {
      throw new Error('OUTBOX_CLAIM_LOST');
    }
  }

  private async markPublishFailure(
    event: ClaimedOutboxEvent,
    error: unknown,
  ): Promise<void> {
    const terminal = event.attempts >= OUTBOX_MAX_DISPATCH_ATTEMPTS;

    const backoffMs = Math.min(
      1_000 * 2 ** Math.min(event.attempts, 10),
      15 * 60 * 1_000,
    );

    const errorCategory =
      error instanceof Error ? error.name.slice(0, 100) : 'UNKNOWN_ERROR';

    this.logger.warn({
      msg: terminal
        ? 'outbox event failed permanently'
        : 'outbox event publication failed; will retry',
      outboxId: event.id,
      extractionId: event.extractionId,
      attempts: event.attempts,
      maxAttempts: OUTBOX_MAX_DISPATCH_ATTEMPTS,
      terminal,
      retryInMs: terminal ? undefined : backoffMs,
      errorCategory,
    });

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.documentProcessingOutbox.updateMany({
        where: {
          id: event.id,
          lockToken: event.lockToken,
          status: 'PROCESSING',
        },
        data: {
          status: terminal ? 'FAILED' : 'PENDING',
          availableAt: terminal ? new Date() : new Date(Date.now() + backoffMs),
          lockedAt: null,
          lockToken: null,
          lastError: errorCategory,
        },
      });

      if (result.count !== 1 || !terminal) {
        return;
      }

      const extraction = await tx.documentExtraction.findUnique({
        where: { id: event.extractionId },
        include: { document: true },
      });

      if (!extraction) {
        return;
      }

      if (
        extraction.status === ExtractionStatus.NEEDS_REVIEW ||
        extraction.status === ExtractionStatus.COMPLETED ||
        extraction.status === ExtractionStatus.FAILED
      ) {
        return;
      }

      await tx.documentExtraction.update({
        where: { id: event.extractionId },
        data: {
          status: ExtractionStatus.FAILED,
          failureReason: 'DOCUMENT_QUEUE_DISPATCH_FAILED',
        },
      });

      if (extraction.document.status !== DocumentStatus.ARCHIVED) {
        await tx.medicalDocument.update({
          where: { id: extraction.document.id },
          data: {
            status: DocumentStatus.FAILED,
          },
        });
      }

      await this.auditService.record(
        {
          subjectId: extraction.document.userId,
          actorId: extraction.document.userId,
          action: AuditAction.UPDATE,
          resourceType: 'DOCUMENT_EXTRACTION',
          resourceId: event.extractionId,
          metadata: {
            operation: 'document_queue_dispatch_failed',
            executionMode: 'SYSTEM_OUTBOX',
            attempts: event.attempts,
            failureReason: 'DOCUMENT_QUEUE_DISPATCH_FAILED',
          },
        },
        tx,
      );
    });
  }

  private async dispatchEvent(event: ClaimedOutboxEvent): Promise<void> {
    try {
      const jobId = `document-extraction-${event.extractionId}`;

      await this.queue.add(
        DOCUMENT_PROCESSING_JOB,
        {
          extractionId: event.extractionId,
          ...(isValidRequestId(event.correlationId)
            ? { correlationId: event.correlationId }
            : {}),
        },
        {
          jobId,
          attempts: 5,
          backoff: {
            type: 'exponential',
            delay: 3_000,
          },
          removeOnComplete: 1_000,
          removeOnFail: 5_000,
        },
      );

      await this.markPublished(event);

      this.logger.log({
        msg: 'outbox event published',
        outboxId: event.id,
        extractionId: event.extractionId,
        attempts: event.attempts,
        jobId,
      });
    } catch (error) {
      try {
        await this.markPublishFailure(event, error);
      } catch {
        this.logger.error({
          msg: 'Unable to persist outbox publication failure',
          outboxId: event.id,
        });
      }

      throw error;
    }
  }
  private startDispatch(): Promise<void> {
    if (this.shuttingDown) {
      return Promise.resolve();
    }

    // Prevent overlapping polling operations.
    if (this.dispatchInFlight) {
      return this.dispatchInFlight;
    }

    const operation = this.dispatchSafely();

    const trackedOperation: Promise<void> = operation.finally(() => {
      this.dispatchInFlight = undefined;
    });

    this.dispatchInFlight = trackedOperation;

    return trackedOperation;
  }
  private async dispatchSafely(): Promise<void> {
    try {
      const events = await this.claimBatch();

      for (const event of events) {
        const dispatch = () => this.dispatchEvent(event);

        try {
          // Restore the originating request's correlation ID, if recorded.
          await (isValidRequestId(event.correlationId)
            ? runWithRequestContext({ requestId: event.correlationId }, dispatch)
            : dispatch());
        } catch {
          // Already recorded and logged by dispatchEvent/markPublishFailure.
        }
      }
    } catch (error) {
      this.logger.error({
        msg: 'Document-processing outbox polling failed',
        err: error,
      });
    }
  }
}
