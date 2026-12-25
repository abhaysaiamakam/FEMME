
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  DocumentStatus,
  ExtractionStatus,
  Prisma,
} from '../../generated/prisma/client.js';

import { getRequestId } from '../../observability/request-context.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { recordDocumentEvent } from '../medical-documents/document-events.js';
import { assertNotPartnerDocument } from '../fertility/partner-documents.js';

@Injectable()
export class DocumentProcessingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  async requestProcessing(
    actorId: string,
    documentId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent processing requests for one document.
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

      const document = await tx.medicalDocument.findUnique({
        where: { id: documentId },
      });

      if (!document || document.userId !== actorId) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      if (document.status === DocumentStatus.ARCHIVED) {
        throw new NotFoundException(
          'Medical document not found',
        );
      }

      await assertNotPartnerDocument(tx, document.id);

      // Processing is an owner-controlled operation.
      // Shared READ permission does not grant AI processing rights.
      const authorization =
        await this.accessControl.authorize(tx, {
          actorId,
          ownerId: document.userId,
          resourceType: 'MEDICAL_DOCUMENT',
          resourceId: document.id,
          action: 'READ',
          requiredScope: 'MEDICAL_DOCUMENTS',
          purpose: 'DOCUMENT_REVIEW',
        });

      if (!authorization.authorized) {
        throw new ForbiddenException(
          'Active document-processing consent is required',
        );
      }

      const latestExtraction =
        await tx.documentExtraction.findFirst({
          where: {
            documentId: document.id,
          },
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        });

      if (
        latestExtraction &&
        latestExtraction.status !== ExtractionStatus.FAILED
      ) {
        throw new ConflictException(
          'A document extraction already exists or is awaiting review',
        );
      }

      const extraction =
        await tx.documentExtraction.create({
          data: {
            documentId: document.id,
            status: ExtractionStatus.PENDING,
          },
        });

      // The outbox event and extraction are committed together.
      await tx.documentProcessingOutbox.create({
        data: {
          extractionId: extraction.id,
          correlationId: getRequestId() ?? null,
        },
      });

      await tx.medicalDocument.update({
        where: {
          id: document.id,
        },
        data: {
          status: DocumentStatus.PROCESSING,
        },
      });

      await recordDocumentEvent(tx, { userId: document.userId, documentId: document.id, kind: 'PROCESSING_REQUESTED' });

      await this.auditService.record(
        {
          subjectId: document.userId,
          actorId,
          action: AuditAction.CREATE,
          resourceType: 'DOCUMENT_EXTRACTION',
          resourceId: extraction.id,
          metadata: {
            operation: 'document_extraction_requested',
            documentType: document.type,
          },
        },
        tx,
      );

      return {
        documentId: document.id,
        extractionId: extraction.id,
        status: ExtractionStatus.PENDING,
        dispatchStatus: 'PENDING',
        requestedAt: extraction.createdAt,
      };
    });
  }
}
