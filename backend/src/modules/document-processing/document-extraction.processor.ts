import { Inject, Injectable, Logger } from '@nestjs/common';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';

import {
  AuditAction,
  DocumentStatus,
  DocumentObservationStatus,
  ExtractionStatus,
  Prisma,
} from '../../generated/prisma/client.js';

import type { Job } from 'bullmq';
import { UnrecoverableError } from 'bullmq';

import { createHash } from 'node:crypto';

import { Readable, Transform } from 'node:stream';


import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import { PRIVATE_DOCUMENT_STORAGE } from '../private-storage/private-storage.constants.js';
import { isDamagedFile } from '../private-storage/encryption/stored-file.errors.js';
import { readTypeSuggestion, type TypeSuggestion } from './type-suggestion.js';
import { isPartnerDocument } from '../fertility/partner-documents.js';
import { readConditionMentions, withoutConditionMentions, type ReadMention } from './condition-mentions.js';

import type {
  PrivateDocumentStorage,
  SupportedDocumentMimeType,
} from '../private-storage/private-storage.types.js';

import {
  DOCUMENT_PROCESSING_QUEUE,
  DOCUMENT_PROCESSING_JOB,
} from './document-processing.constants.js';

import type { DocumentProcessingJobData } from './document-processing.constants.js';
import {
  getRequestId,
  isValidRequestId,
  runWithRequestContext,
} from '../../observability/request-context.js';
import { recordDocumentEvent } from '../medical-documents/document-events.js';

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const PROCESSING_TIMEOUT_MS = 10 * 60 * 1000;

/** Media types the backend sends to the intelligence service (contract: `contracts/intelligence`). */
export const SUPPORTED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface ProcessingContext {
  extractionId: string;
  documentId: string;
  ownerId: string;
  storageKey: string;
  checksum: string | null;
  mimeType: SupportedDocumentMimeType;
  /** Only with her consent to it (M5.7, DOC-078). */
  findConditions?: boolean;
}

interface ValidatedLaboratoryObservation {
  testName: string;
  originalValue: string;
  unit: string | null;
  referenceRange: string | null;
  reportedFlag: string | null;
  evidence: string;
  sourcePage: number;
}

interface ValidatedExtraction {
  processingVersion: string;
  confidence: number | null;
  extractedData: Prisma.InputJsonValue;
  laboratoryResults: ValidatedLaboratoryObservation[];
  typeSuggestion: TypeSuggestion | null;
  conditionMentions: ReadMention[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateExtractionResponse(
  value: unknown,
  extractionId: string,
  expectedChecksum: string,
): ValidatedExtraction {
  if (!isRecord(value)) {
    throw new UnrecoverableError('INVALID_INTELLIGENCE_RESPONSE');
  }

  if (
    value.extractionId !== extractionId ||
    typeof value.processingVersion !== 'string' ||
    value.processingVersion.length === 0 ||
    typeof value.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(value.sha256) ||
    value.sha256.toLowerCase() !== expectedChecksum.toLowerCase()
  ) {
    throw new UnrecoverableError('INTELLIGENCE_RESPONSE_INTEGRITY_FAILED');
  }

  const confidence = value.confidence;

  if (
    confidence !== null &&
    (!isFiniteNumber(confidence) || confidence < 0 || confidence > 1)
  ) {
    throw new UnrecoverableError('INVALID_EXTRACTION_CONFIDENCE');
  }

  const data = value.extractedData;

  if (!isRecord(data)) {
    throw new UnrecoverableError('INVALID_EXTRACTED_DATA');
  }

  if (
    !Number.isSafeInteger(data.pageCount) ||
    (data.pageCount as number) < 1 ||
    (data.pageCount as number) > 100 ||
    !Array.isArray(data.pages) ||
    data.pages.length !== data.pageCount ||
    !Array.isArray(data.laboratoryResults) ||
    !Array.isArray(data.warnings)
  ) {
    throw new UnrecoverableError('INVALID_EXTRACTION_STRUCTURE');
  }

  for (const page of data.pages) {
    if (
      !isRecord(page) ||
      !Number.isSafeInteger(page.pageNumber) ||
      typeof page.extractionMethod !== 'string' ||
      !isFiniteNumber(page.characterCount) ||
      (page.ocrConfidence !== null &&
        (!isFiniteNumber(page.ocrConfidence) ||
          page.ocrConfidence < 0 ||
          page.ocrConfidence > 1))
    ) {
      throw new UnrecoverableError('INVALID_EXTRACTION_PAGE');
    }
  }

  const laboratoryResults = data.laboratoryResults.map(
    (result): ValidatedLaboratoryObservation => {
      if (!isRecord(result)) {
        throw new UnrecoverableError('INVALID_LABORATORY_OBSERVATION');
      }

      const optionalText = (key: string, maxLength: number): string | null => {
        const candidate = result[key];

        if (candidate === undefined || candidate === null) {
          return null;
        }

        if (typeof candidate !== 'string' || candidate.length > maxLength) {
          throw new UnrecoverableError('INVALID_LABORATORY_OBSERVATION');
        }

        return candidate.length === 0 ? null : candidate;
      };

      const testName = result.testName;
      const originalValue = result.originalValue;
      const evidence = result.evidence;
      const sourcePage = result.sourcePage;

      if (
        typeof testName !== 'string' ||
        testName.trim().length === 0 ||
        testName.length > 255 ||
        typeof originalValue !== 'string' ||
        originalValue.trim().length === 0 ||
        originalValue.length > 255 ||
        typeof evidence !== 'string' ||
        evidence.trim().length === 0 ||
        !Number.isSafeInteger(sourcePage) ||
        (sourcePage as number) < 1 ||
        (sourcePage as number) > (data.pageCount as number)
      ) {
        throw new UnrecoverableError('INVALID_LABORATORY_OBSERVATION');
      }

      return {
        testName,
        originalValue,
        unit: optionalText('unit', 100),
        referenceRange: optionalText('referenceRange', 255),
        reportedFlag: optionalText('reportedFlag', 32),
        evidence,
        sourcePage: sourcePage as number,
      };
    },
  );

  return {
    processingVersion: value.processingVersion,
    confidence,
    extractedData: withoutConditionMentions(data) as Prisma.InputJsonValue,
    laboratoryResults,
    typeSuggestion: readTypeSuggestion(data.typeSuggestion),
    conditionMentions: readConditionMentions(data, data.pageCount as number),
  };
}

@Injectable()
@Processor(DOCUMENT_PROCESSING_QUEUE, {
  concurrency: 2,
})
export class DocumentExtractionProcessor extends WorkerHost {
  private readonly logger = new Logger(DocumentExtractionProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,

    @Inject(PRIVATE_DOCUMENT_STORAGE)
    private readonly storage: PrivateDocumentStorage,
  ) {
    super();
  }

  async process(
    job: Job<DocumentProcessingJobData>,
  ): Promise<Record<string, unknown>> {
    const correlationId = job.data?.correlationId;

    // Restore the originating request's correlation ID for logs and the
    // intelligence call. Invalid values are ignored, never trusted.
    return isValidRequestId(correlationId)
      ? runWithRequestContext({ requestId: correlationId }, () =>
          this.processJob(job),
        )
      : this.processJob(job);
  }

  /**
   * Dead-letter outcome for failures the processor never sees (OPS-003,
   * M0.5 decision D4 A). BullMQ fails a job that stalled more than
   * `maxStalledCount` times without running `process`, so the `catch` in
   * `processJob` cannot mark it FAILED. BullMQ emits `failed` on the worker
   * that moves the job to the failed set; only a final failure has
   * `finishedOn` set (a failure BullMQ will retry does not). `markFailed` is
   * idempotent: a job already marked by `processJob`, or whose result was
   * committed, is left unchanged.
   */
  @OnWorkerEvent('failed')
  async onJobFailed(
    job: Job<DocumentProcessingJobData> | undefined,
    error: Error | undefined,
  ): Promise<void> {
    if (!job?.finishedOn || job.name !== DOCUMENT_PROCESSING_JOB) {
      return;
    }

    const extractionId = job.data?.extractionId;

    if (typeof extractionId !== 'string' || extractionId.length === 0) {
      return;
    }

    const stalled = /stalled/i.test(error?.message ?? job.failedReason ?? '');

    try {
      await this.markFailed(
        extractionId,
        stalled ? 'DOCUMENT_PROCESSING_STALLED' : 'DOCUMENT_PROCESSING_FAILED',
      );
    } catch {
      this.logger.error({
        msg: 'Unable to persist the dead-letter outcome of a failed job',
        extractionId,
      });
    }
  }

  private async processJob(
    job: Job<DocumentProcessingJobData>,
  ): Promise<Record<string, unknown>> {
    if (
      job.name !== DOCUMENT_PROCESSING_JOB ||
      !job.data ||
      typeof job.data.extractionId !== 'string' ||
      job.data.extractionId.length === 0
    ) {
      throw new UnrecoverableError('INVALID_DOCUMENT_PROCESSING_JOB');
    }

    const extractionId = job.data.extractionId;

    try {
      const context = await this.beginProcessing(extractionId);

      if (!context) {
        return {
          extractionId,
          skipped: true,
        };
      }

      const extracted = await this.callIntelligenceService(context);

      const saved = await this.persistExtraction(context, extracted);

      return {
        extractionId,
        status: saved ? 'NEEDS_REVIEW' : 'SKIPPED',
      };
    } catch (error) {
      const attempts = job.opts.attempts ?? 1;
      const currentAttempt = job.attemptsMade + 1;
      const finalAttempt = currentAttempt >= attempts;

      // Log bounded diagnostic information without logging
      // document contents, extracted observations or credentials.
      const errorDetails =
        error instanceof Error
          ? `${error.name}: ${error.message}`.slice(0, 300)
          : 'Unknown error';

      this.logger.error({
        msg: 'Document processing attempt failed',
        extractionId,
        attempt: currentAttempt,
        maxAttempts: attempts,
        finalAttempt,
        error: errorDetails,
      });

      if (error instanceof UnrecoverableError || finalAttempt) {
        try {
          await this.markFailed(
            extractionId,
            error instanceof UnrecoverableError
              ? 'DOCUMENT_EXTRACTION_VALIDATION_FAILED'
              : 'DOCUMENT_PROCESSING_FAILED',
          );
        } catch {
          this.logger.error(
            'Unable to persist terminal document-processing failure',
          );
        }
      }

      throw error;
    }
  }
  private async beginProcessing(
    extractionId: string,
  ): Promise<ProcessingContext | null> {
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.documentExtraction.findUnique({
        where: { id: extractionId },
        select: { documentId: true },
      });

      if (!initial) {
        return null;
      }

      await tx.$queryRaw`
        SELECT "id"
        FROM "MedicalDocument"
        WHERE "id" = ${initial.documentId}
        FOR UPDATE
      `;

      const extraction = await tx.documentExtraction.findUnique({
        where: { id: extractionId },
        include: { document: true },
      });

      if (!extraction) {
        return null;
      }

      if (
        extraction.status === ExtractionStatus.NEEDS_REVIEW ||
        extraction.status === ExtractionStatus.COMPLETED ||
        extraction.status === ExtractionStatus.FAILED
      ) {
        return null;
      }

      const document = extraction.document;

      if (document.status === DocumentStatus.ARCHIVED) {
        await tx.documentExtraction.update({
          where: { id: extractionId },
          data: {
            status: ExtractionStatus.FAILED,
            failureReason: 'DOCUMENT_ARCHIVED',
          },
        });

        return null;
      }

      // M7.5 D4: marked as her partner's after she asked for it to be read, it is not read.
      if (await isPartnerDocument(tx, document.id)) {
        await tx.documentExtraction.update({ where: { id: extractionId }, data: { status: ExtractionStatus.FAILED, failureReason: 'PARTNER_DOCUMENT' } });
        await tx.medicalDocument.update({ where: { id: document.id }, data: { status: DocumentStatus.UPLOADED } });
        return null;
      }

      const authorization = await this.accessControl.authorize(tx, {
        actorId: document.userId,
        ownerId: document.userId,
        resourceType: 'MEDICAL_DOCUMENT',
        resourceId: document.id,
        action: 'UPDATE',
        requiredScope: 'MEDICAL_DOCUMENTS',
        purpose: 'DOCUMENT_REVIEW',
      });

      if (!authorization.authorized) {
        await tx.documentExtraction.update({
          where: { id: extractionId },
          data: {
            status: ExtractionStatus.FAILED,
            failureReason: 'DOCUMENT_REVIEW_CONSENT_NOT_ACTIVE',
          },
        });

        await tx.medicalDocument.update({
          where: { id: document.id },
          data: {
            status: DocumentStatus.UPLOADED,
          },
        });

        return null;
      }

      if (!SUPPORTED_MIME_TYPES.has(document.mimeType)) {
        throw new UnrecoverableError('UNSUPPORTED_STORED_DOCUMENT_TYPE');
      }

      await tx.documentExtraction.update({
        where: { id: extractionId },
        data: {
          status: ExtractionStatus.PROCESSING,
          failureReason: null,
        },
      });

      await tx.medicalDocument.update({
        where: { id: document.id },
        data: {
          status: DocumentStatus.PROCESSING,
        },
      });

      await this.auditService.record(
        {
          subjectId: document.userId,
          actorId: document.userId,
          action: AuditAction.UPDATE,
          resourceType: 'DOCUMENT_EXTRACTION',
          resourceId: extractionId,
          metadata: {
            operation: 'document_extraction_started',
            executionMode: 'SYSTEM_WORKER',
            authority: 'CURRENT_OWNER_CONSENT',
          },
        },
        tx,
      );

      return {
        extractionId,
        documentId: document.id,
        ownerId: document.userId,
        storageKey: document.storageKey,
        checksum: document.checksum,
        mimeType: document.mimeType as SupportedDocumentMimeType,
        findConditions: await this.mayFindConditions(tx, document),
      };
    });
  }

  /** Her consent to look for conditions her documents name, which is not her consent to read them (M5.7, D4). */
  private async mayFindConditions(tx: Prisma.TransactionClient, document: { id: string; userId: string }): Promise<boolean> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: document.userId,
      ownerId: document.userId,
      resourceType: 'MEDICAL_DOCUMENT',
      resourceId: document.id,
      action: 'UPDATE',
      requiredScope: 'MEDICAL_DOCUMENTS',
      purpose: 'CONDITION_MENTIONS',
    });
    return decision.authorized;
  }

  private async callIntelligenceService(
    context: ProcessingContext,
  ): Promise<ValidatedExtraction> {
    const baseUrl = process.env.FEMME_INTELLIGENCE_URL;
    const serviceToken = process.env.FEMME_INTELLIGENCE_TOKEN;

    if (!baseUrl || !serviceToken) {
      throw new Error('INTELLIGENCE_SERVICE_CONFIGURATION_MISSING');
    }

    let endpoint: URL;

    try {
      const base = new URL(baseUrl);

      if (
        !['http:', 'https:'].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.search ||
        base.hash
      ) {
        throw new Error('Invalid service URL');
      }

      endpoint = new URL(
        `/internal/v1/document-extractions/${encodeURIComponent(context.extractionId)}`,
        base,
      );
    } catch {
      throw new Error('INTELLIGENCE_SERVICE_URL_INVALID');
    }

    if (!context.checksum) {
      throw new UnrecoverableError('DOCUMENT_CHECKSUM_MISSING');
    }

    // A damaged file differs from its upload, however far in the damage is.
    const damaged = (error: unknown) =>
      isDamagedFile(error) ? new UnrecoverableError('PRIVATE_DOCUMENT_CHECKSUM_MISMATCH') : error;

    const source = await this.storage.openReadStream(context.storageKey).catch((error: unknown) => {
      throw damaged(error);
    });

    const hash = createHash('sha256');
    let calculatedChecksum: string | undefined;

    const hashingStream = new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk);
        callback(null, chunk);
      },

      flush(callback) {
        calculatedChecksum = hash.digest('hex');
        callback();
      },
    });

    source.on('error', (error) => {
      hashingStream.destroy(error);
    });

    source.pipe(hashingStream);

    try {
      const requestOptions = {
        method: 'POST',
        headers: {
          'Content-Type': context.mimeType,
          'X-Femme-Service-Token': serviceToken,
          ...(context.findConditions ? { 'X-Femme-Find-Conditions': 'yes' } : {}),
          ...(getRequestId() ? { 'X-Request-ID': getRequestId() as string } : {}),
        },
        body: Readable.toWeb(hashingStream),
        duplex: 'half',
        redirect: 'error',
        signal: AbortSignal.timeout(PROCESSING_TIMEOUT_MS),
      } as RequestInit & { duplex: 'half' };

      const response = await fetch(endpoint, requestOptions);

      if (!response.ok) {
        const status = response.status;

        if ([400, 401, 403, 413, 415, 422].includes(status)) {
          throw new UnrecoverableError(
            `INTELLIGENCE_SERVICE_REJECTED_${status}`,
          );
        }

        throw new Error(`INTELLIGENCE_SERVICE_UNAVAILABLE_${status}`);
      }

      if (!calculatedChecksum) {
        throw new Error('DOCUMENT_STREAM_DID_NOT_COMPLETE');
      }

      if (calculatedChecksum.toLowerCase() !== context.checksum.toLowerCase()) {
        throw new UnrecoverableError('PRIVATE_DOCUMENT_CHECKSUM_MISMATCH');
      }

      const body = await this.readLimitedResponse(response);

      return validateExtractionResponse(
        body,
        context.extractionId,
        calculatedChecksum,
      );
    } catch (error) {
      // The request fails with a network error when the file does: say what happened to the file.
      throw isDamagedFile(source.errored) ? damaged(source.errored) : error;
    } finally {
      if (!source.destroyed) {
        source.destroy();
      }

      if (!hashingStream.destroyed) {
        hashingStream.destroy();
      }
    }
  }

  private async readLimitedResponse(response: Response): Promise<unknown> {
    const contentType =
      response.headers.get('content-type')?.toLowerCase() ?? '';

    if (!contentType.includes('application/json')) {
      throw new UnrecoverableError('INTELLIGENCE_RESPONSE_NOT_JSON');
    }

    const declaredLength = response.headers.get('content-length');

    if (declaredLength && Number(declaredLength) > MAX_RESPONSE_BYTES) {
      throw new UnrecoverableError('INTELLIGENCE_RESPONSE_TOO_LARGE');
    }

    if (!response.body) {
      throw new UnrecoverableError('INTELLIGENCE_RESPONSE_EMPTY');
    }

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        total += value.byteLength;

        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel();

          throw new UnrecoverableError('INTELLIGENCE_RESPONSE_TOO_LARGE');
        }

        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    try {
      return JSON.parse(
        Buffer.concat(chunks, total).toString('utf8'),
      ) as unknown;
    } catch {
      throw new UnrecoverableError('INTELLIGENCE_RESPONSE_INVALID_JSON');
    }
  }

  private async persistExtraction(
    context: ProcessingContext,
    result: ValidatedExtraction,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
      SELECT "id"
      FROM "MedicalDocument"
      WHERE "id" = ${context.documentId}
      FOR UPDATE
    `;

      const extraction = await tx.documentExtraction.findUnique({
        where: { id: context.extractionId },
        include: { document: true },
      });

      if (!extraction) {
        return false;
      }

      if (
        extraction.status === ExtractionStatus.NEEDS_REVIEW ||
        extraction.status === ExtractionStatus.COMPLETED ||
        extraction.status === ExtractionStatus.FAILED
      ) {
        return false;
      }

      if (extraction.document.status === DocumentStatus.ARCHIVED) {
        await tx.documentExtraction.update({
          where: { id: context.extractionId },
          data: {
            status: ExtractionStatus.FAILED,
            failureReason: 'DOCUMENT_ARCHIVED_DURING_PROCESSING',
          },
        });

        return false;
      }

      const authorization = await this.accessControl.authorize(tx, {
        actorId: extraction.document.userId,
        ownerId: extraction.document.userId,
        resourceType: 'MEDICAL_DOCUMENT',
        resourceId: extraction.document.id,
        action: 'UPDATE',
        requiredScope: 'MEDICAL_DOCUMENTS',
        purpose: 'DOCUMENT_REVIEW',
      });

      if (!authorization.authorized) {
        await tx.documentExtraction.update({
          where: { id: context.extractionId },
          data: {
            status: ExtractionStatus.FAILED,
            failureReason: 'DOCUMENT_REVIEW_CONSENT_WITHDRAWN',
          },
        });

        await tx.medicalDocument.update({
          where: { id: context.documentId },
          data: { status: DocumentStatus.UPLOADED },
        });

        return false;
      }

      // M7.5 D4: marked while it was being read; what was read is dropped.
      if (await isPartnerDocument(tx, context.documentId)) {
        await tx.documentExtraction.update({ where: { id: context.extractionId }, data: { status: ExtractionStatus.FAILED, failureReason: 'PARTNER_DOCUMENT' } });
        await tx.medicalDocument.update({ where: { id: context.documentId }, data: { status: DocumentStatus.UPLOADED } });
        return false;
      }

      // Persist individually reviewable observations.
      // The unique (extractionId, position) constraint protects
      // against duplicate observation creation.
      if (result.laboratoryResults.length > 0) {
        const now = new Date();

        const created = await tx.documentObservation.createMany({
          data: result.laboratoryResults.map((observation, position) => ({
            extractionId: context.extractionId,
            position,

            originalTestName: observation.testName,
            originalValue: observation.originalValue,
            originalUnit: observation.unit,
            originalReferenceRange: observation.referenceRange,
            originalReportedFlag: observation.reportedFlag,
            originalEvidence: observation.evidence,
            sourcePage: observation.sourcePage,

            reviewStatus: DocumentObservationStatus.PENDING_REVIEW,

            createdAt: now,
            updatedAt: now,
          })),
        });

        if (created.count !== result.laboratoryResults.length) {
          throw new Error('DOCUMENT_OBSERVATION_PERSISTENCE_INCOMPLETE');
        }
      }

      // M5.7: kept only if it was asked for and she still agrees; otherwise dropped.
      if (context.findConditions && result.conditionMentions.length > 0 && (await this.mayFindConditions(tx, extraction.document))) {
        await tx.documentConditionMention.createMany({
          data: result.conditionMentions.map((mention) => ({ ...mention, userId: extraction.document.userId, documentId: context.documentId, extractionId: context.extractionId })),
          // the same document read again does not ask twice
          skipDuplicates: true,
        });
      }

      // Preserve the original extraction response, apart from the sentences above.
      await tx.documentExtraction.update({
        where: { id: context.extractionId },
        data: {
          status: ExtractionStatus.NEEDS_REVIEW,
          extractedData: result.extractedData,
          confidence: result.confidence,
          processingVersion: result.processingVersion,
          failureReason: null,
        },
      });

      // Never the type itself (M5.2, C4): only a suggestion beside it, and none when it already agrees.
      const suggestion = result.typeSuggestion?.type === extraction.document.type ? null : result.typeSuggestion;

      await tx.medicalDocument.update({
        where: { id: context.documentId },
        data: {
          status: DocumentStatus.AWAITING_REVIEW,
          suggestedType: suggestion?.type ?? null,
          suggestedLevel: suggestion?.level ?? null,
          suggestedRules: suggestion?.rulesVersion ?? null,
        },
      });

      await recordDocumentEvent(tx, { userId: extraction.document.userId, documentId: context.documentId, kind: 'READ', detail: { processingVersion: result.processingVersion.slice(0, 80) } });

      await this.auditService.record(
        {
          subjectId: extraction.document.userId,
          actorId: extraction.document.userId,
          action: AuditAction.UPDATE,
          resourceType: 'DOCUMENT_EXTRACTION',
          resourceId: context.extractionId,
          metadata: {
            operation: 'document_extraction_completed',
            resultStatus: 'NEEDS_REVIEW',
            executionMode: 'SYSTEM_WORKER',
            requiresPatientReview: true,
            observationCount: result.laboratoryResults.length,
          },
        },
        tx,
      );

      return true;
    });
  }

  private async markFailed(
    extractionId: string,
    failureReason: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const extraction = await tx.documentExtraction.findUnique({
        where: { id: extractionId },
        select: { documentId: true },
      });

      if (!extraction) {
        return;
      }

      await tx.$queryRaw`
        SELECT "id"
        FROM "MedicalDocument"
        WHERE "id" = ${extraction.documentId}
        FOR UPDATE
      `;

      const current = await tx.documentExtraction.findUnique({
        where: { id: extractionId },
        include: { document: true },
      });

      if (!current) {
        return;
      }

      if (
        current.status === ExtractionStatus.NEEDS_REVIEW ||
        current.status === ExtractionStatus.COMPLETED ||
        current.status === ExtractionStatus.FAILED
      ) {
        return;
      }

      await tx.documentExtraction.update({
        where: { id: extractionId },
        data: {
          status: ExtractionStatus.FAILED,
          failureReason,
        },
      });

      if (current.document.status !== DocumentStatus.ARCHIVED) {
        await tx.medicalDocument.update({
          where: { id: current.document.id },
          data: {
            status: DocumentStatus.FAILED,
          },
        });
      }

      await recordDocumentEvent(tx, { userId: current.document.userId, documentId: current.document.id, kind: 'READ_FAILED' });

      await this.auditService.record(
        {
          subjectId: current.document.userId,
          actorId: current.document.userId,
          action: AuditAction.UPDATE,
          resourceType: 'DOCUMENT_EXTRACTION',
          resourceId: extractionId,
          metadata: {
            operation: 'document_extraction_failed',
            executionMode: 'SYSTEM_WORKER',
            failureReason,
          },
        },
        tx,
      );
    });
  }
}
