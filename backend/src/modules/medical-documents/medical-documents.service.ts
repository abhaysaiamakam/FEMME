
import { dateView, preferenceTimeZone, recordDateColumns, requestDate, storedDate } from '../health-records/record-dates.js';
import { codeOptionalUnit } from '../units/unit-coding.js';
import { codeLabTest } from '../laboratory-results/lab-test-coding.js';
import { countReview, recordDocumentEvent, reviewEventKind } from './document-events.js';
import { isCalendarDay, readDateSuggestions, readRowHints } from '../document-processing/extraction-hints.js';
import { PartialDate } from '../health-records/partial-date.js';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ReviewDocumentObservationDto,
} from './dto/review-document-observation.dto.js';
import {
  AuditAction,
  DocumentStatus,
  DocumentType,
  Prisma,
  DocumentObservationReviewAction,
  DocumentObservationReviewerRole,
  DocumentObservationStatus,
  ExtractionStatus,
  RecordSource,
  VerificationStatus,
  InputChannel,
  type DatePrecision,
  type TimeZoneSource,
} from '../../generated/prisma/client.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withProvenance } from '../health-records/record-markers.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { DocumentTagsService } from './tags/document-tags.service.js';
import { DocumentFileValidationService } from '../private-storage/document-file-validation.service.js';
import { FileRefusedException } from '../private-storage/scanning/malware-scanner.service.js';
import {
  PRIVATE_DOCUMENT_STORAGE,
} from '../private-storage/private-storage.constants.js';

import type {
  PrivateDocumentStorage,
} from '../private-storage/private-storage.types.js';

import { CreateMedicalDocumentDto } from './dto/create-medical-document.dto.js';
import { ListMedicalDocumentsDto } from './dto/list-medical-documents.dto.js';
import { toLaboratoryValue } from '../health-records/laboratory-value.js';
import { WORKFLOW_PROVENANCE, evidenceClassOf } from '../health-records/provenance.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { assertNotPartnerDocument } from '../fertility/partner-documents.js';

const NO_SUGGESTION = { suggestedType: null, suggestedLevel: null, suggestedRules: null } as const;

@Injectable()
export class MedicalDocumentsService {
  private readonly logger = new Logger(
    MedicalDocumentsService.name,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
    private readonly fileValidation: DocumentFileValidationService,
    @Inject(PRIVATE_DOCUMENT_STORAGE)
    private readonly storage: PrivateDocumentStorage,
    private readonly outbox: OutboxService,
    private readonly tags: DocumentTagsService,
  ) {}

  private purposeFor(
    actorId: string,
    ownerId: string,
  ): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeDocument(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    documentId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEDICAL_DOCUMENT',
      resourceId: documentId,
      action,
      requiredScope: 'MEDICAL_DOCUMENTS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new NotFoundException(
        'Medical document not found',
      );
    }
  }

  private async authorizeCollection(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEDICAL_DOCUMENT_COLLECTION',
      resourceId: ownerId,
      action: 'READ',
      requiredScope: 'MEDICAL_DOCUMENTS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new ForbiddenException(
        'Unable to access medical documents',
      );
    }
  }

  private sanitizeFilename(filename: string): string {
    const normalizedPath = filename.replace(/\\/g, '/');
    const basename = normalizedPath.split('/').pop() ?? '';

    const sanitized = basename
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim();

    if (
      !sanitized ||
      sanitized === '.' ||
      sanitized === '..' ||
      sanitized.length > 255
    ) {
      throw new BadRequestException(
        'Invalid document filename',
      );
    }

    return sanitized;
  }

  private toPublicDocument(document: {
    id: string;
    userId: string;
    type: DocumentType;
    status: DocumentStatus;
    originalFilename: string;
    mimeType: string;
    fileSize: bigint;
    documentDate: Date | null;
    documentOn: Date | null;
    documentPrecision: DatePrecision | null;
    documentTimeZone: string | null;
    documentTimeZoneSource: TimeZoneSource | null;
    uploadedAt: Date;
    createdAt: Date;
    updatedAt: Date;
    source: RecordSource;
    verification: VerificationStatus;
    inputChannel: InputChannel;
    healthEventId?: string | null;
    suggestedType: DocumentType | null;
    suggestedLevel: string | null;
    suggestedRules: string | null;
  }, forOwner: boolean) {
    const documentDate = storedDate(document, 'document');

    return withProvenance({
      id: document.id,
      userId: document.userId,
      type: document.type,
      status: document.status,
      originalFilename: document.originalFilename,
      mimeType: document.mimeType,
      fileSize: document.fileSize.toString(),
      // The document's own date (M2.8): the instant only when it is one; `documentOn` says what is known of it.
      documentDate: documentDate?.precision === 'DATETIME' ? document.documentDate : null,
      documentOn: dateView(document, 'MedicalDocument', 'document'),
      uploadedAt: document.uploadedAt,
      // The interaction it belongs to (M2.5) is shown to her only.
      ...(forOwner ? { healthEventId: document.healthEventId ?? null } : {}),
      // A suggested kind (M5.2), for her to accept or dismiss; not shared, and not offered on an archived document.
      ...(forOwner
        ? {
            typeSuggestion:
              document.suggestedType && document.status !== DocumentStatus.ARCHIVED
                ? { type: document.suggestedType, level: document.suggestedLevel, rulesVersion: document.suggestedRules }
                : null,
          }
        : {}),
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      // Provenance of the uploaded original (ADR-041); the interceptor derives the class.
      source: document.source,
      verification: document.verification,
      inputChannel: document.inputChannel,
    });
  }

  // ---------------------------------------------------------
  // UPLOAD
  // ---------------------------------------------------------

  /** That she was refused is recorded; the file and its name are not (M5.1). Nothing else is written. */
  private async recordRefusedUpload(userId: string): Promise<void> {
    await this.auditService.record({
      subjectId: userId,
      actorId: userId,
      action: AuditAction.ACCESS_DENIED,
      resourceType: 'MEDICAL_DOCUMENT',
      metadata: { operation: 'medical_document_upload_refused', reason: 'FAILED_SAFETY_CHECK' },
    });
  }

  async createDocument(
    userId: string,
    dto: CreateMedicalDocumentDto,
    uploadedFile: Express.Multer.File,
    claim?: IdempotencyClaim,
  ) {
    if (!uploadedFile?.path || !uploadedFile.originalname) {
      throw new BadRequestException(
        'A document file is required',
      );
    }

    const safeFilename = this.sanitizeFilename(
      uploadedFile.originalname,
    );

    const stored = await this.fileValidation.validateAndStore(uploadedFile).catch(async (error: unknown) => {
      if (error instanceof FileRefusedException) await this.recordRefusedUpload(userId);
      throw error;
    });

    try {
      const document = await this.prisma.$transaction(
        async (tx) => {
          // The document's own date, when she gives one: a partial date, or the legacy value as before (M2.8).
          const documentDate = requestDate('document', dto, await preferenceTimeZone(tx, userId)) ?? null;

          const created = await tx.medicalDocument.create({
            data: {
              ...WORKFLOW_PROVENANCE.documentUpload,
              userId,
              type: dto.type,
              originalFilename: safeFilename,
              mimeType: stored.mimeType,
              fileSize: BigInt(stored.size),
              storageKey: stored.storageKey,
              checksum: stored.checksum,
              ...recordDateColumns('document', documentDate),
            },
          });

          await this.authorizeDocument(
            tx,
            userId,
            created.userId,
            created.id,
            'CREATE',
          );

          await this.auditService.record(
            {
              subjectId: created.userId,
              actorId: userId,
              action: AuditAction.CREATE,
              resourceType: 'MEDICAL_DOCUMENT',
              resourceId: created.id,
              metadata: {
                operation: 'medical_document_uploaded',
                documentType: created.type,
                mimeType: created.mimeType,
                fileSize: stored.size,
              },
            },
            tx,
          );

          await recordDocumentEvent(tx, { userId: created.userId, documentId: created.id, kind: 'UPLOADED', detail: { type: created.type } });
          await recordIdempotency(tx, claim, created.id);

          return created;
        },
      );

      // After the commit, so that of two identical uploads at once the later one can see the earlier.
      return { ...this.toPublicDocument(document, true), duplicateOf: await this.earlierIdentical(document) };
    } catch (error) {
      // Compensate for database transaction failures.
      try {
        await this.storage.delete(stored.storageKey);
      } catch (cleanupError) {
        this.logger.error(
          'Unable to clean up a document after database failure',
          cleanupError instanceof Error
            ? cleanupError.stack
            : undefined,
        );
      }

      throw error;
    }
  }

  // ---------------------------------------------------------
  // LIST AND FILTERS
  // ---------------------------------------------------------

  private buildWhere(
    ownerId: string,
    filters: ListMedicalDocumentsDto,
  ): Prisma.MedicalDocumentWhereInput {
    return {
      userId: ownerId,
      ...(filters.type ? { type: filters.type } : {}),
      status: filters.status ?? {
        not: DocumentStatus.ARCHIVED,
      },
    };
  }

  private async listForOwner(
    tx: Prisma.TransactionClient,
    ownerId: string,
    filters: ListMedicalDocumentsDto,
    forOwner: boolean,
  ) {
    const where = {
      ...this.buildWhere(ownerId, filters),
      ...(filters.tagId && forOwner ? this.tags.listFilter(ownerId, filters.tagId) : {}),
    };
    const limit = filters.limit ?? 50;

    if (filters.cursor) {
      const cursorRecord = await tx.medicalDocument.findFirst({
        where: {
          id: filters.cursor,
          ...where,
        },
        select: {
          id: true,
        },
      });

      if (!cursorRecord) {
        throw new BadRequestException(
          'The pagination cursor is invalid for these filters',
        );
      }
    }

    const records = await tx.medicalDocument.findMany({
      where,
      orderBy: [
        { uploadedAt: 'desc' },
        { id: 'desc' },
      ],
      ...(filters.cursor
        ? {
            cursor: { id: filters.cursor },
            skip: 1,
          }
        : {}),
      take: limit + 1,
    });

    const hasMore = records.length > limit;

    const data = hasMore
      ? records.slice(0, limit)
      : records;

    return {
      data: data.map((document) =>
        this.toPublicDocument(document, forOwner),
      ),
      nextCursor: hasMore
        ? data[data.length - 1]?.id ?? null
        : null,
    };
  }

  async listMyDocuments(
    userId: string,
    filters: ListMedicalDocumentsDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(
        tx,
        userId,
        userId,
      );

      return this.listForOwner(
        tx,
        userId,
        filters,
        true,
      );
    });
  }

  async listSharedDocuments(
    actorId: string,
    ownerId: string,
    filters: ListMedicalDocumentsDto,
  ) {
    if (filters.status === DocumentStatus.ARCHIVED) {
      throw new ForbiddenException(
        'Archived documents are not available through shared access',
      );
    }

    // Tags are hers alone (M5.2, C2). Refused whatever the id, so the answer says nothing about any tag.
    if (filters.tagId !== undefined) {
      throw new BadRequestException('Tag filtering is available only on your own documents');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(
        tx,
        actorId,
        ownerId,
      );

      return this.listForOwner(
        tx,
        ownerId,
        filters,
        actorId === ownerId,
      );
    });
  }

  // ---------------------------------------------------------
  // READ ONE
  // ---------------------------------------------------------

  async getDocument(
    actorId: string,
    documentId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.medicalDocument.findUnique({
        where: {
          id: documentId,
        },
      });

      if (!document) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      await this.authorizeDocument(
        tx,
        actorId,
        document.userId,
        document.id,
        'READ',
      );

      if (
        actorId !== document.userId &&
        document.status === DocumentStatus.ARCHIVED
      ) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      const forOwner = actorId === document.userId;
      return {
        ...this.toPublicDocument(document, forOwner),
        // Hers alone: it speaks of another of her documents, which a share may not cover.
        ...(forOwner ? { duplicateOf: await this.earlierIdentical(document, tx) } : {}),
      };
    });
  }

  /**
   * The first of her own documents with the same bytes as this one, uploaded before it (M5.2, DD-025).
   * Only the owner's documents are looked at, and an identical upload is stored all the same.
   */
  private async earlierIdentical(
    document: { id: string; userId: string; checksum: string | null; uploadedAt: Date },
    db: Pick<Prisma.TransactionClient, 'medicalDocument'> = this.prisma,
  ): Promise<string | null> {
    if (!document.checksum) return null;
    const earlier = await db.medicalDocument.findFirst({
      where: {
        userId: document.userId,
        checksum: document.checksum,
        OR: [{ uploadedAt: { lt: document.uploadedAt } }, { uploadedAt: document.uploadedAt, id: { lt: document.id } }],
      },
      orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return earlier?.id ?? null;
  }

  /**
   * Changes what kind of document this is (M5.2, D3). Owner only; not while archived, nor away from
   * prescription while a medication points to it. `expectedType` is what she saw when she chose.
   */
  async changeType(actorId: string, documentId: string, change: { type: DocumentType; expectedType: DocumentType }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockOwnForChange(tx, actorId, documentId);
      // Already so: a repeated request succeeds and records nothing.
      if (existing.type === change.type) return this.toPublicDocument(existing, true);
      if (existing.type !== change.expectedType) {
        throw new ConflictException({ statusCode: 409, error: 'DOCUMENT_TYPE_CHANGED', message: 'The document type has changed since it was shown. Reload it and try again.' });
      }
      return this.applyType(tx, actorId, existing, change.type, { operation: 'medical_document_type_changed' });
    });
  }

  /**
   * She accepts the suggested kind (M5.2, C4, A3): the only way a suggestion changes a type. `type` is the one she
   * saw; refused if the suggestion has changed or gone. The same rules as a change by hand apply.
   */
  async acceptTypeSuggestion(actorId: string, documentId: string, type: DocumentType) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockOwnForChange(tx, actorId, documentId);
      if (existing.suggestedType !== type) {
        throw new ConflictException({ statusCode: 409, error: 'SUGGESTION_CHANGED', message: 'That suggestion is no longer offered. Reload the document and try again.' });
      }
      return this.applyType(tx, actorId, existing, type, { operation: 'medical_document_type_suggestion_accepted', rulesVersion: existing.suggestedRules });
    });
  }

  /** She turns the suggestion down. Dismissing when there is none changes and records nothing. */
  async dismissTypeSuggestion(actorId: string, documentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockOwnForChange(tx, actorId, documentId);
      if (!existing.suggestedType) return this.toPublicDocument(existing, true);
      const updated = await tx.medicalDocument.update({ where: { id: documentId }, data: NO_SUGGESTION });
      await recordDocumentEvent(tx, { userId: existing.userId, documentId, kind: 'TYPE_SUGGESTION_DISMISSED', detail: { suggestedType: existing.suggestedType } });
      await this.recordDocumentChange(tx, actorId, documentId, {
        operation: 'medical_document_type_suggestion_dismissed',
        suggestedType: existing.suggestedType,
        rulesVersion: existing.suggestedRules,
      });
      return this.toPublicDocument(updated, true);
    });
  }

  /**
   * She accepts a date the document printed (M5.3 stage C, D9, D10). It sets the document's own date and nothing else:
   * no result is touched. The day must be the suggested one or one of the two readings of an ambiguous printed date,
   * so she can only choose among readings of what is printed; refused if the suggestion has changed or gone.
   */
  async acceptDateSuggestion(actorId: string, documentId: string, choice: { kind: 'COLLECTED' | 'REPORTED'; date: string }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockOwnForChange(tx, actorId, documentId);
      const extraction = await tx.documentExtraction.findFirst({ where: { documentId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const suggestion = readDateSuggestions(extraction?.extractedData).find((item) => item.kind === choice.kind);
      const offered = suggestion ? (suggestion.date ? [suggestion.date] : suggestion.readings) : [];
      if (!suggestion || !isCalendarDay(choice.date) || !offered.includes(choice.date)) {
        throw new ConflictException({ statusCode: 409, error: 'SUGGESTION_CHANGED', message: 'That date is not offered for this document. Reload it and try again.' });
      }
      const [year, month, day] = choice.date.split('-').map(Number) as [number, number, number];
      const updated = await tx.medicalDocument.update({
        where: { id: documentId },
        data: recordDateColumns('document', PartialDate.calendar('DAY', year, month, day)),
      });
      await recordDocumentEvent(tx, { userId: existing.userId, documentId, kind: 'DATE_ACCEPTED', detail: { dateKind: choice.kind } });
      await this.recordDocumentChange(tx, actorId, documentId, {
        operation: 'medical_document_date_suggestion_accepted',
        kind: choice.kind,
        printed: suggestion.printed,
        newDate: choice.date,
        previousPrecision: existing.documentPrecision ?? null,
        previousDate: existing.documentOn ? existing.documentOn.toISOString().slice(0, 10) : null,
      });
      return this.toPublicDocument(updated, true);
    });
  }

  /** Her document, locked, and open to change. */
  private async lockOwnForChange(tx: Prisma.TransactionClient, actorId: string, documentId: string) {
    await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} FOR UPDATE`;
    const existing = await tx.medicalDocument.findUnique({ where: { id: documentId } });
    // another account's document answers as a missing one
    if (!existing || existing.userId !== actorId) throw new NotFoundException('Medical document not found');
    await this.authorizeDocument(tx, actorId, existing.userId, existing.id, 'UPDATE');
    if (existing.status === DocumentStatus.ARCHIVED) throw new ConflictException('An archived document cannot be changed');
    return existing;
  }

  private async applyType(
    tx: Prisma.TransactionClient,
    actorId: string,
    existing: { id: string; type: DocumentType },
    type: DocumentType,
    metadata: Record<string, string | null>,
  ) {
    if (existing.type === DocumentType.PRESCRIPTION && (await tx.medication.count({ where: { prescriptionDocumentId: existing.id } }))) {
      throw new ConflictException({ statusCode: 409, error: 'LINKED_AS_PRESCRIPTION', message: 'A medication uses this document as its prescription. Remove that link first.' });
    }
    // Her choice settles the question: any suggestion goes with it.
    const updated = await tx.medicalDocument.update({ where: { id: existing.id }, data: { type, ...NO_SUGGESTION } });
    await recordDocumentEvent(tx, {
      userId: updated.userId,
      documentId: existing.id,
      kind: metadata.operation === 'medical_document_type_suggestion_accepted' ? 'TYPE_SUGGESTION_ACCEPTED' : 'TYPE_CHANGED',
      detail: { previousType: existing.type, newType: type },
    });
    await this.recordDocumentChange(tx, actorId, existing.id, { ...metadata, previousType: existing.type, newType: type });
    return this.toPublicDocument(updated, true);
  }

  private recordDocumentChange(tx: Prisma.TransactionClient, actorId: string, documentId: string, metadata: Record<string, string | null>) {
    return this.auditService.record(
      { subjectId: actorId, actorId, action: AuditAction.UPDATE, resourceType: 'MEDICAL_DOCUMENT', resourceId: documentId, metadata },
      tx,
    );
  }

  async getDocumentObservations(
  actorId: string,
  documentId: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const document = await tx.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!document || actorId !== document.userId) {
      throw new NotFoundException('Medical document not found');
    }

    await this.authorizeDocument(
      tx,
      actorId,
      document.userId,
      document.id,
      'READ',
    );

    const extraction = await tx.documentExtraction.findFirst({
      where: { documentId },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });

    if (!extraction) {
      return {
        documentId,
        documentStatus: document.status,
        extractionStatus: null,
        observations: [],
      };
    }

    const observations = await tx.documentObservation.findMany({
      where: {
        extractionId: extraction.id,
      },
      orderBy: {
        position: 'asc',
      },
      include: {
        reviews: {
          orderBy: {
            createdAt: 'asc',
          },
        },
        laboratoryResult: {
          select: { id: true },
        },
      },
    });

    const extracted = extraction.extractedData as { laboratoryResults?: unknown } | null;
    const extractedRows = Array.isArray(extracted?.laboratoryResults) ? extracted.laboratoryResults : [];

    return {
      documentId,
      documentStatus: document.status,
      extractionStatus: extraction.status,
      processingVersion: extraction.processingVersion,
      // M5.5 (DOC-029): what to check each value against: the number of pages read, and the original document
      pageCount: typeof (extraction.extractedData as { pageCount?: unknown } | null)?.pageCount === 'number' ? (extraction.extractedData as { pageCount: number }).pageCount : null,
      original: { url: `/health/documents/${documentId}/download` },
      // Dates the document prints (M5.3 stage C): suggestions only, which change nothing until she accepts one.
      dateSuggestions: readDateSuggestions(extraction.extractedData),

      observations: observations.map((observation) => ({
        id: observation.id,
        position: observation.position,

        original: {
          testName: observation.originalTestName,
          value: observation.originalValue,
          unit: observation.originalUnit,
          referenceRange: observation.originalReferenceRange,
          reportedFlag: observation.originalReportedFlag,
          evidence: observation.originalEvidence,
          sourcePage: observation.sourcePage,
        },

        reviewed: {
          testName: observation.reviewedTestName,
          value: observation.reviewedValue,
          unit: observation.reviewedUnit,
          referenceRange: observation.reviewedReferenceRange,
          reportedFlag: observation.reviewedReportedFlag,
        },

        reviewStatus: observation.reviewStatus,
        reviewedAt: observation.reviewedAt,

        // How the reading was reached (M5.3 stage C): a level with reasons, and notes. Never an accuracy, and every
        // row still needs her review whatever its level.
        reading: readRowHints(extractedRows[observation.position]),

        // Extracted evidence, not a health record (ADR-041): its review state
        // is never health-record verification. A confirmed value becomes a
        // separate LaboratoryResult with its own provenance.
        evidence: {
          kind: 'EXTRACTED_EVIDENCE' as const,
          informationClass: evidenceClassOf(observation.reviewStatus),
          reviewState: observation.reviewStatus,
        },

        // The health record confirmed from this evidence (M2.2). The evidence
        // stays when she corrects or deletes that record: REMOVED means it was
        // confirmed and its record has since been deleted.
        laboratoryResult: {
          id: observation.laboratoryResult?.id ?? null,
          state: promotedRecordState(
            observation.reviewStatus,
            observation.laboratoryResult !== null,
          ),
        },

        reviews: observation.reviews.map((review) => ({
          id: review.id,
          reviewerRole: review.reviewerRole,
          action: review.action,
          reviewedTestName: review.reviewedTestName,
          reviewedValue: review.reviewedValue,
          reviewedUnit: review.reviewedUnit,
          reviewedReferenceRange: review.reviewedReferenceRange,
          reviewedReportedFlag: review.reviewedReportedFlag,
          reviewNote: review.reviewNote,
          createdAt: review.createdAt,
        })),
      })),
    };
  });
}
async reviewDocumentObservation(
  actorId: string,
  documentId: string,
  observationId: string,
  dto: ReviewDocumentObservationDto,
) {
  return this.prisma.$transaction(async (tx) => {
    // Serialize all review operations for this document.
    const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "MedicalDocument"
      WHERE "id" = ${documentId}
      FOR UPDATE
    `;

    if (lockedRows.length === 0) {
      throw new NotFoundException('Medical document not found');
    }

    const document = await tx.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!document || actorId !== document.userId) {
      throw new NotFoundException('Medical document not found');
    }

    await this.authorizeDocument(
      tx,
      actorId,
      document.userId,
      document.id,
      'UPDATE',
    );

    if (
      document.status === DocumentStatus.ARCHIVED ||
      document.status !== DocumentStatus.AWAITING_REVIEW
    ) {
      throw new ConflictException(
        'This document is not currently awaiting review',
      );
    }

    const extraction = await tx.documentExtraction.findFirst({
      where: { documentId },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });

    if (
      !extraction ||
      extraction.status !== ExtractionStatus.NEEDS_REVIEW
    ) {
      throw new ConflictException(
        'No extraction is currently awaiting review',
      );
    }

    const observation = await tx.documentObservation.findFirst({
      where: {
        id: observationId,
        extractionId: extraction.id,
      },
    });

    if (!observation) {
      throw new NotFoundException(
        'Document observation not found',
      );
    }

    if (
      observation.reviewStatus !==
      DocumentObservationStatus.PENDING_REVIEW
    ) {
      throw new ConflictException(
        'This observation has already been reviewed',
      );
    }

    await assertNotPartnerDocument(tx, document.id);

    const hasCorrectionFields =
      dto.testName !== undefined ||
      dto.value !== undefined ||
      dto.unit !== undefined ||
      dto.referenceRange !== undefined ||
      dto.reportedFlag !== undefined;

    if (
      dto.action !== DocumentObservationReviewAction.CORRECTED &&
      hasCorrectionFields
    ) {
      throw new BadRequestException(
        'Correction fields are only allowed for CORRECTED actions',
      );
    }

    let acceptedValues: {
      testName: string;
      value: string;
      unit: string | null;
      referenceRange: string | null;
      reportedFlag: string | null;
    } | null = null;

    if (dto.action === DocumentObservationReviewAction.CONFIRMED) {
      acceptedValues = {
        testName: observation.originalTestName,
        value: observation.originalValue,
        unit: observation.originalUnit,
        referenceRange: observation.originalReferenceRange,
        reportedFlag: observation.originalReportedFlag,
      };
    }

    if (dto.action === DocumentObservationReviewAction.CORRECTED) {
      if (!hasCorrectionFields) {
        throw new BadRequestException(
          'At least one corrected field is required',
        );
      }

      if (dto.testName === null || dto.value === null) {
        throw new BadRequestException(
          'Test name and value cannot be null',
        );
      }

      const testName =
        dto.testName !== undefined
          ? dto.testName
          : observation.originalTestName;

      const value =
        dto.value !== undefined
          ? dto.value
          : observation.originalValue;

      if (!testName?.trim() || !value?.trim()) {
        throw new BadRequestException(
          'Test name and value cannot be empty',
        );
      }

      const optionalValue = (
        provided: string | null | undefined,
        original: string | null,
      ) => {
        if (provided === undefined) {
          return original;
        }

        return provided?.trim() || null;
      };

      acceptedValues = {
        testName: testName.trim(),
        value: value.trim(),

        unit: optionalValue(
          dto.unit,
          observation.originalUnit,
        ),

        referenceRange: optionalValue(
          dto.referenceRange,
          observation.originalReferenceRange,
        ),

        reportedFlag: optionalValue(
          dto.reportedFlag,
          observation.originalReportedFlag,
        ),
      };
    }

    const now = new Date();

    const statusByAction = {
      [DocumentObservationReviewAction.CONFIRMED]:
        DocumentObservationStatus.USER_CONFIRMED,

      [DocumentObservationReviewAction.CORRECTED]:
        DocumentObservationStatus.USER_CORRECTED,

      [DocumentObservationReviewAction.REJECTED]:
        DocumentObservationStatus.REJECTED,
    };

    const reviewStatus = statusByAction[dto.action];

    // Append review history. Never overwrite previous review history.
    await tx.documentObservationReview.create({
      data: {
        observationId,
        actorId,
        reviewerRole: DocumentObservationReviewerRole.PATIENT,
        action: dto.action,

        reviewedTestName: acceptedValues?.testName ?? null,
        reviewedValue: acceptedValues?.value ?? null,
        reviewedUnit: acceptedValues?.unit ?? null,
        reviewedReferenceRange:
          acceptedValues?.referenceRange ?? null,
        reviewedReportedFlag:
          acceptedValues?.reportedFlag ?? null,

        reviewNote: dto.reviewNote?.trim() || null,
      },
    });

    // Rejected observations are never promoted.
    let promotedResultId: string | null = null;

    if (acceptedValues) {
      const normalizedValue =
        toLaboratoryValue(acceptedValues.value);

      const result = await tx.laboratoryResult.create({
        data: {
          userId: document.userId,

          sourceDocumentId: document.id,
          sourceObservationId: observation.id,

          testName: acceptedValues.testName,
          // The laboratory vocabulary's reading of the name (M5.5): exact or not at all; the name is kept as it is.
          ...codeLabTest(acceptedValues.testName),
          value: normalizedValue.value,
          textValue: normalizedValue.textValue,
          unit: acceptedValues.unit,
          // The registry reading of the reported unit (M2.3): flagged when unknown, never refused, the text kept.
          ...codeOptionalUnit(acceptedValues.unit),
          referenceRange: acceptedValues.referenceRange,
          ...WORKFLOW_PROVENANCE.documentReviewConfirmation,

          metadata: {
            sourcePage: observation.sourcePage,
            reportedFlag: acceptedValues.reportedFlag,
            processingVersion: extraction.processingVersion,
          },
        },
      });

      promotedResultId = result.id;
    }

    const updatedObservation =
      await tx.documentObservation.update({
        where: {
          id: observation.id,
        },

        data: {
          reviewStatus,
          reviewedById: actorId,
          reviewedAt: now,

          reviewedTestName: acceptedValues?.testName ?? null,
          reviewedValue: acceptedValues?.value ?? null,
          reviewedUnit: acceptedValues?.unit ?? null,
          reviewedReferenceRange:
            acceptedValues?.referenceRange ?? null,
          reviewedReportedFlag:
            acceptedValues?.reportedFlag ?? null,
        },
      });

    const remainingPending =
      await tx.documentObservation.count({
        where: {
          extractionId: extraction.id,
          reviewStatus:
            DocumentObservationStatus.PENDING_REVIEW,
        },
      });

    const extractionCompleted = remainingPending === 0;

    if (extractionCompleted) {
      await tx.documentExtraction.update({
        where: { id: extraction.id },
        data: {
          status: ExtractionStatus.COMPLETED,
          reviewedAt: now,
          reviewedBy: actorId,
        },
      });

      await tx.medicalDocument.update({
        where: { id: document.id },
        data: {
          status: DocumentStatus.CONFIRMED,
        },
      });
    }

    // M5.5 (DOC-008, DOC-062): the history of the document, and the day's correction counts; ids and counts only.
    await recordDocumentEvent(tx, { userId: document.userId, documentId: document.id, kind: reviewEventKind(dto.action), detail: { observationId }, at: now });
    if (extractionCompleted) await recordDocumentEvent(tx, { userId: document.userId, documentId: document.id, kind: 'REVIEW_FINISHED', at: now });
    await countReview(tx, extraction.processingVersion, dto.action, now);

    // Never put extracted medical values or evidence in audit metadata.
    await this.auditService.record(
      {
        subjectId: document.userId,
        actorId,
        action: AuditAction.UPDATE,
        resourceType: 'MEDICAL_DOCUMENT',
        resourceId: document.id,
        metadata: {
          operation: 'document_observation_reviewed',
          observationId,
          reviewAction: dto.action,
          reviewStatus,
          promotedToLaboratoryResult:
            promotedResultId !== null,
          extractionCompleted,
        },
      },
      tx,
    );

    return {
      observationId: updatedObservation.id,
      reviewStatus: updatedObservation.reviewStatus,
      reviewedAt: updatedObservation.reviewedAt,
      laboratoryResultId: promotedResultId,
      remainingPending,
      extractionCompleted,
    };
  });
}
  // ---------------------------------------------------------
  // SECURE DOWNLOAD
  // ---------------------------------------------------------

  async getDocumentDownload(
    actorId: string,
    documentId: string,
  ) {
    const document = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.medicalDocument.findUnique({
          where: {
            id: documentId,
          },
        });

        if (!existing) {
          throw new NotFoundException(
            'Medical document not found',
          );
        }

        await this.authorizeDocument(
          tx,
          actorId,
          existing.userId,
          existing.id,
          'READ',
        );

        // Archived files cannot be downloaded.
        if (existing.status === DocumentStatus.ARCHIVED) {
          throw new NotFoundException(
            'Medical document not found',
          );
        }

        await this.auditService.record(
          {
            subjectId: existing.userId,
            actorId,
            action: AuditAction.READ,
            resourceType: 'MEDICAL_DOCUMENT',
            resourceId: existing.id,
            metadata: {
              operation: 'medical_document_downloaded',
            },
          },
          tx,
        );

        return existing;
      },
    );

    // File access begins only after successful authorization.
    const stream = await this.storage.openReadStream(
      document.storageKey,
    );

    const extensionByMimeType: Record<string, string> = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };

    return {
      stream,
      mimeType: document.mimeType,
      fileSize: document.fileSize.toString(),
      downloadFilename:
        `medical-document-${document.id}.` +
        (extensionByMimeType[document.mimeType] ?? 'bin'),
    };
  }

  // ---------------------------------------------------------
  // ARCHIVE
  // ---------------------------------------------------------

  /** Says which of her healthcare interactions a document belongs to, or removes that link (M2.5, IDN-012). Owner only. */
  /**
   * The history of one of her documents (M5.5 stage C, DOC-008): what happened and when, oldest first. Owner only;
   * names, times and ids, never a value or text. Events from before the history was kept are marked reconstructed.
   */
  async getDocumentEvents(actorId: string, documentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const document = await tx.medicalDocument.findUnique({ where: { id: documentId }, select: { id: true, userId: true } });
      if (!document || document.userId !== actorId) throw new NotFoundException('Medical document not found');
      await this.authorizeDocument(tx, actorId, document.userId, document.id, 'READ');
      const events = await tx.documentEvent.findMany({ where: { documentId, userId: actorId }, orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
      return {
        documentId,
        events: events.map((event) => ({ kind: event.kind, occurredAt: event.occurredAt, reconstructed: event.reconstructed, approximate: event.approximate, detail: event.detail ?? null })),
      };
    });
  }

  /**
   * Her records at a glance for the profile (M5.5 stage C; IDN-010, IDN-011): her documents by type and the five most
   * recent, and her confirmed laboratory results. Owner only; archived documents are not counted.
   */
  async recordsSummary(ownerId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(tx, ownerId, ownerId);
      const where = { userId: ownerId, status: { not: DocumentStatus.ARCHIVED } };
      const [byType, recent, results] = await Promise.all([
        tx.medicalDocument.groupBy({ by: ['type'], where, _count: { _all: true } }),
        tx.medicalDocument.findMany({ where, orderBy: [{ uploadedAt: 'desc' }, { id: 'desc' }], take: 5, select: { id: true, type: true, status: true, uploadedAt: true } }),
        tx.laboratoryResult.count({ where: { userId: ownerId, duplicateOfId: null } }),
      ]);
      return {
        documents: {
          total: byType.reduce((sum, row) => sum + row._count._all, 0),
          byType: Object.fromEntries(byType.map((row) => [row.type, row._count._all])),
          recent,
        },
        laboratoryResults: { total: results },
      };
    });
  }

  async linkInteraction(actorId: string, documentId: string, healthEventId: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Medical document not found');
      const existing = await tx.medicalDocument.findUniqueOrThrow({ where: { id: documentId } });
      await this.authorizeDocument(tx, actorId, existing.userId, existing.id, 'UPDATE');
      // An archived document is not linked anew; it can be unlinked, so that it never pins its event to a type.
      if (existing.status === DocumentStatus.ARCHIVED && healthEventId !== null) throw new ConflictException('An archived document cannot be linked');

      if (healthEventId !== null) {
        // Locked so that its type cannot change before the link is stored. The same answer for missing and not hers.
        const event = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "HealthEvent" WHERE "id" = ${healthEventId} AND "userId" = ${existing.userId}
            AND "type"::text IN ('APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION') FOR SHARE`;
        if (event.length === 0) throw new BadRequestException('healthEventId must be your own appointment, procedure or hospital admission');
      }

      if (existing.healthEventId === healthEventId) return this.toPublicDocument(existing, true);
      const updated = await tx.medicalDocument.update({ where: { id: documentId }, data: { healthEventId } });
      await recordDocumentEvent(tx, { userId: existing.userId, documentId, kind: healthEventId === null ? 'INTERACTION_UNLINKED' : 'INTERACTION_LINKED' });
      await this.auditService.record(
        { subjectId: existing.userId, actorId, action: AuditAction.UPDATE, resourceType: 'MEDICAL_DOCUMENT', resourceId: documentId, metadata: { operation: healthEventId === null ? 'medical_document_unlinked' : 'medical_document_linked' } },
        tx,
      );
      return this.toPublicDocument(updated, true);
    });
  }

  async archiveDocument(
    actorId: string,
    documentId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string }>
      >`
        SELECT "id"
        FROM "MedicalDocument"
        WHERE "id" = ${documentId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      const existing = await tx.medicalDocument.findUnique({
        where: {
          id: documentId,
        },
      });

      if (!existing) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      await this.authorizeDocument(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );

      // Archive is idempotent.
      if (existing.status === DocumentStatus.ARCHIVED) {
        return this.toPublicDocument(existing, true);
      }

      const updated = await tx.medicalDocument.update({
        where: {
          id: documentId,
        },
        data: {
          status: DocumentStatus.ARCHIVED,
        },
      });

      await recordDocumentEvent(tx, { userId: existing.userId, documentId, kind: 'ARCHIVED' });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICAL_DOCUMENT',
          resourceId: documentId,
          metadata: {
            operation: 'medical_document_archived',
            previousStatus: existing.status,
            newStatus: DocumentStatus.ARCHIVED,
          },
        },
        tx,
      );

      return this.toPublicDocument(updated, true);
    });
  }

  /**
   * Deletes one document for good (M2.7, D23; HDF-013): the record, its extraction and read values, then the file.
   * Laboratory results she confirmed from it stay; the database records that their link to it is gone (TD-38).
   * Owner only. The file is removed after the deletion commits, retried until it is gone.
   */
  async deleteDocument(actorId: string, documentId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} FOR UPDATE`;
      const existing = await tx.medicalDocument.findUnique({ where: { id: documentId }, select: { id: true, userId: true, storageKey: true } });
      // another account's document answers as a missing one
      if (!existing || existing.userId !== actorId) throw new NotFoundException('Medical document not found');
      await this.authorizeDocument(tx, actorId, existing.userId, existing.id, 'DELETE');

      const [, shard, object] = existing.storageKey.split('/');
      await tx.medicalDocument.delete({ where: { id: documentId } });
      await this.outbox.enqueue(tx, { type: 'storage.delete', dedupeKey: documentId, payload: { shard, object } });
      await this.auditService.record(
        { subjectId: existing.userId, actorId, action: AuditAction.DELETE, resourceType: 'MEDICAL_DOCUMENT', resourceId: documentId, metadata: { operation: 'medical_document_deleted' } },
        tx,
      );
      return { id: documentId, deleted: true };
    });
  }
}

/** Whether an observation's confirmed value is still in the health record. */
function promotedRecordState(
  reviewStatus: DocumentObservationStatus,
  hasRecord: boolean,
): 'PRESENT' | 'REMOVED' | 'NOT_PROMOTED' {
  if (hasRecord) {
    return 'PRESENT';
  }

  return reviewStatus === DocumentObservationStatus.USER_CONFIRMED ||
    reviewStatus === DocumentObservationStatus.USER_CORRECTED
    ? 'REMOVED'
    : 'NOT_PROMOTED';
}
