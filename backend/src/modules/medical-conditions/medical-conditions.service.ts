
import { TERM_CODING_COLUMNS, codeTerm } from '../vocabularies/term-coding.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  ConditionStatus,
  RecordSource,
  VerificationStatus,
  Prisma,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { PartialDate } from '../health-records/partial-date.js';
import {
  assertRecordDateOrder,
  parseRecordDate,
  preferenceTimeZone,
  readRecordDate,
  recordDateColumns,
  withRecordDates,
} from '../health-records/record-dates.js';

const DATE_FIELDS = ['diagnosed', 'resolved'] as const;

/** API shape of a condition: status as stored, partial dates serialised (plan §3.1, §4.3). */
export function medicalConditionResponse(row: Record<string, unknown>) {
  // M5.7: only a condition she added from a document names one; every other answers as it did before.
  const { sourceDocumentId, ...rest } = row;
  const condition = sourceDocumentId ? row : rest;
  return withRevisionMarker(withRecordDates(condition, DATE_FIELDS) as Record<string, unknown> & { id: string } & StoredProvenance & RevisionColumns);
}

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateMedicalConditionDto } from './dto/create-medical-condition.dto.js';
import { UpdateMedicalConditionDto } from './dto/update-medical-condition.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';

@Injectable()
export class MedicalConditionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  private purposeFor(actorId: string, ownerId: string): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeCondition(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    conditionId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEDICAL_CONDITION',
      resourceId: conditionId,
      action,
      requiredScope: 'CONDITIONS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    // Do not disclose whether another user's record exists.
    if (!decision.authorized) {
      throw new NotFoundException('Medical condition not found');
    }
  }

  /** The top-level timeZone belongs to the legacy instant fields that were sent. */
  private legacyZone(dto: { timeZone?: string; diagnosedAt?: string | null; resolvedAt?: string | null }, field: 'diagnosed' | 'resolved'): string | undefined {
    if (dto.timeZone === undefined) return undefined;
    if (dto.diagnosedAt == null && dto.resolvedAt == null) {
      throw new BadRequestException('timeZone applies only to diagnosedAt or resolvedAt; put it inside the partial date instead');
    }
    return (field === 'diagnosed' ? dto.diagnosedAt : dto.resolvedAt) != null ? dto.timeZone : undefined;
  }

  /** Refuses only a certain reversal (plan §4.2); overlapping partial dates are valid. */
  private assertDateOrder(diagnosed: PartialDate | null, resolved: PartialDate | null): void {
    assertRecordDateOrder(diagnosed, resolved, 'resolvedAt cannot be earlier than diagnosedAt');
  }

  /** The capture zone of a recorded instant never changes for the same instant (plan §4.1). */
  private assertCaptureUnchanged(field: 'diagnosed' | 'resolved', existing: Record<string, unknown>, next: PartialDate | null | undefined): void {
    if (!next) return;
    const before = readRecordDate(existing, field)?.serialize();
    const after = next.serialize();
    if (before?.precision === 'DATETIME' && after.precision === 'DATETIME' && before.value === after.value &&
        (before.timeZone !== after.timeZone || before.timeZoneSource !== after.timeZoneSource)) {
      throw new ConflictException(`The capture time zone of ${field}On is immutable; correct the instant to record a new capture`);
    }
  }

  async listMyConditions(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'MEDICAL_CONDITION_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'CONDITIONS',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException('Unable to access health records');
      }

      const conditions = await tx.medicalCondition.findMany({
        where: { userId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });
      return conditions.map(medicalConditionResponse);
    });
  }

  async getCondition(actorId: string, conditionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const condition = await tx.medicalCondition.findUnique({
        where: { id: conditionId },
      });

      if (!condition) {
        throw new NotFoundException('Medical condition not found');
      }

      await this.authorizeCondition(
        tx,
        actorId,
        condition.userId,
        condition.id,
        'READ',
      );

      // M5.7: which of her documents it came from is hers to see, not a share's.
      const { sourceDocumentId, ...shared } = condition;
      return medicalConditionResponse(actorId === condition.userId ? { ...shared, sourceDocumentId } : shared);
    });
  }

  async createCondition(
    userId: string,
    dto: CreateMedicalConditionDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    return this.prisma.$transaction(async (tx) => {
      const zone = await preferenceTimeZone(tx, userId);
      const diagnosed = parseRecordDate('diagnosed', { date: dto.diagnosedOn, legacyInstant: dto.diagnosedAt, legacyTimeZone: this.legacyZone(dto, 'diagnosed') }, zone) ?? null;
      const resolved = parseRecordDate('resolved', { date: dto.resolvedOn, legacyInstant: dto.resolvedAt, legacyTimeZone: this.legacyZone(dto, 'resolved') }, zone) ?? null;
      this.assertDateOrder(diagnosed, resolved);

      const condition = await tx.medicalCondition.create({
        data: {
          userId,
          name: dto.name,
          // The vocabulary reading of the name (M2.3); the name stays as she wrote it.
          ...codeTerm('condition-module', dto.name, dto.termCode),
          code: dto.code?.trim() || null,
          description: dto.description?.trim() || null,
          status: dto.status ?? ConditionStatus.UNDER_INVESTIGATION,
          ...recordDateColumns('diagnosed', diagnosed),
          ...recordDateColumns('resolved', resolved),

          // Provenance is controlled by the backend.
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });

      await this.authorizeCondition(
        tx,
        userId,
        condition.userId,
        condition.id,
        'CREATE',
      );

      await this.auditService.record(
        {
          subjectId: condition.userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'MEDICAL_CONDITION',
          resourceId: condition.id,
          metadata: {
            operation: 'medical_condition_created',
            changedFields: Object.keys(dto).sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, condition.id);

      return medicalConditionResponse(condition);
    });
  }

  /**
   * A condition she said yes to after a document of hers named it (M5.7, DOC-078): recorded as extracted and confirmed by
   * her, with the document it came from. Only the owner-checked mention service calls this.
   */
  async createFromDocument(tx: Prisma.TransactionClient, userId: string, source: { conditionCode: string; name: string; documentId: string }) {
    const condition = await tx.medicalCondition.create({
      data: {
        userId,
        name: source.name,
        ...codeTerm('condition-module', source.name, source.conditionCode),
        sourceDocumentId: source.documentId,
        ...WORKFLOW_PROVENANCE.documentReviewConfirmation,
      },
    });
    await this.authorizeCondition(tx, userId, condition.userId, condition.id, 'CREATE');
    await this.auditService.record(
      {
        subjectId: userId,
        actorId: userId,
        action: AuditAction.CREATE,
        resourceType: 'MEDICAL_CONDITION',
        resourceId: condition.id,
        metadata: { operation: 'medical_condition_created', changedFields: ['name', 'sourceDocumentId'], source: RecordSource.AI_EXTRACTED, verification: VerificationStatus.USER_CONFIRMED },
      },
      tx,
    );
    return medicalConditionResponse(condition);
  }

  async ownCondition(tx: Prisma.TransactionClient, userId: string, conditionId: string) {
    return medicalConditionResponse(await tx.medicalCondition.findFirstOrThrow({ where: { id: conditionId, userId } }));
  }

  async updateCondition(
    actorId: string,
    conditionId: string,
    dto: UpdateMedicalConditionDto,
  ) {
    // Explicitly inspect DTO values. Object.keys() is unreliable
    // for detecting empty class instances after NestJS transformation.
    const hasChanges =
      dto.name !== undefined ||
      dto.termCode !== undefined ||
      dto.code !== undefined ||
      dto.description !== undefined ||
      dto.status !== undefined ||
      dto.diagnosedAt !== undefined ||
      dto.diagnosedOn !== undefined ||
      dto.resolvedAt !== undefined ||
      dto.resolvedOn !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent updates and deletes of this condition.
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicalCondition"
        WHERE "id" = ${conditionId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medical condition not found');
      }

      const existing = await tx.medicalCondition.findUnique({
        where: { id: conditionId },
      });

      if (!existing) {
        throw new NotFoundException('Medical condition not found');
      }

      await this.authorizeCondition(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );

      const data: {
        name?: string;
        code?: string | null;
        description?: string | null;
        status?: ConditionStatus;
      } & Record<string, unknown> = {};
      const changedFields: string[] = [];

      if (dto.name !== undefined) {
        data.name = dto.name;
      }

      if (dto.code !== undefined) {
        data.code = dto.code?.trim() || null;
      }

      // Re-read when the text or the chosen term changes (derived; not listed as edited unless she sent termCode).
      // (Sending the same name again changes nothing, so an unchanged legacy row stays as it was.)
      const reread = (dto.name !== undefined && dto.name !== existing.name) || dto.termCode !== undefined;
      if (reread) {
        Object.assign(data, codeTerm('condition-module', dto.name ?? existing.name, dto.termCode));
      }

      if (dto.description !== undefined) {
        data.description = dto.description?.trim() || null;
      }

      if (dto.status !== undefined) {
        data.status = dto.status;
      }

      changedFields.push(...Object.keys(data).filter((field) => !TERM_CODING_COLUMNS.includes(field)));
      if (dto.termCode !== undefined) {
        changedFields.push('termCode');
      }

      const zone = await preferenceTimeZone(tx, existing.userId);
      const diagnosed = parseRecordDate('diagnosed', { date: dto.diagnosedOn, legacyInstant: dto.diagnosedAt, legacyTimeZone: this.legacyZone(dto, 'diagnosed') }, zone);
      const resolved = parseRecordDate('resolved', { date: dto.resolvedOn, legacyInstant: dto.resolvedAt, legacyTimeZone: this.legacyZone(dto, 'resolved') }, zone);
      this.assertCaptureUnchanged('diagnosed', existing, diagnosed);
      this.assertCaptureUnchanged('resolved', existing, resolved);
      if (diagnosed !== undefined) {
        Object.assign(data, recordDateColumns('diagnosed', diagnosed));
        changedFields.push('diagnosedAt');
      }
      if (resolved !== undefined) {
        Object.assign(data, recordDateColumns('resolved', resolved));
        changedFields.push('resolvedAt');
      }

      this.assertDateOrder(
        diagnosed !== undefined ? diagnosed : readRecordDate(existing, 'diagnosed'),
        resolved !== undefined ? resolved : readRecordDate(existing, 'resolved'),
      );

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields,
        // Resolving or reactivating a condition is a status change, not a correction.
        statusFields: ['status', 'resolvedAt'],
      });

      const updated = await tx.medicalCondition.update({
        where: { id: conditionId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICAL_CONDITION',
          resourceId: conditionId,
          metadata: {
            operation: 'medical_condition_updated',
            changedFields: [...changedFields].sort(),
          },
        },
        tx,
      );

      return medicalConditionResponse(updated);
    });
  }

  async deleteCondition(actorId: string, conditionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicalCondition"
        WHERE "id" = ${conditionId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medical condition not found');
      }

      const existing = await tx.medicalCondition.findUnique({
        where: { id: conditionId },
      });

      if (!existing) {
        throw new NotFoundException('Medical condition not found');
      }

      await this.authorizeCondition(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'DELETE',
      );

      await tx.medicalCondition.delete({
        where: { id: conditionId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICAL_CONDITION',
          resourceId: conditionId,
          metadata: {
            operation: 'medical_condition_deleted',
          },
        },
        tx,
      );

      return {
        id: conditionId,
        deleted: true,
      };
    });
  }
}
