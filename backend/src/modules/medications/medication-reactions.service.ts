
import { assertRecordDateOrder, dateEditFields, newestStartFirst, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateMedicationReactionDto } from './dto/create-medication-reaction.dto.js';
import { UpdateMedicationReactionDto } from './dto/update-medication-reaction.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';

/** Typed response mapper for a medication reaction (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function medicationReactionResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'MedicationReaction', REACTION_DATES));
}

/** The partial dates of a medication reaction (M2.8 stage C). A start is always stated, possibly as UNKNOWN. */
const REACTION_DATES = ['started', 'ended'] as const;

@Injectable()
export class MedicationReactionsService {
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

  private async findMedication(
    tx: Prisma.TransactionClient,
    medicationId: string,
    lock = false,
  ) {
    if (lock) {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Medication"
        WHERE "id" = ${medicationId}
        FOR UPDATE
      `;

      if (rows.length === 0) {
        throw new NotFoundException('Medication not found');
      }
    }

    const medication = await tx.medication.findUnique({
      where: { id: medicationId },
    });

    if (!medication) {
      throw new NotFoundException('Medication not found');
    }

    return medication;
  }

  private async authorizeMedication(
    tx: Prisma.TransactionClient,
    actorId: string,
    medication: { id: string; userId: string },
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId: medication.userId,
      resourceType: 'MEDICATION',
      resourceId: medication.id,
      action,
      requiredScope: 'MEDICATIONS',
      purpose: this.purposeFor(actorId, medication.userId),
    });

    if (!decision.authorized) {
      // Another person's medication is answered exactly as a medication that does not exist (M6.1 F-01).
      throw new NotFoundException('Medication not found');
    }
  }

  private normalizeText(
    value: string | null | undefined,
  ): string | null {
    if (value === undefined || value === null) {
      return null;
    }

    return value.trim() || null;
  }

  private async assertSymptomOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    symptomEntryId: string,
  ): Promise<void> {
    const symptom = await tx.symptomEntry.findFirst({
      where: {
        id: symptomEntryId,
        userId,
      },
      select: { id: true },
    });

    if (!symptom) {
      throw new BadRequestException(
        'symptomEntryId must reference a symptom belonging to the authenticated user',
      );
    }
  }

  async createReaction(
    actorId: string,
    medicationId: string,
    dto: CreateMedicationReactionDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    return this.prisma.$transaction(async (tx) => {
      const medication = await this.findMedication(
        tx,
        medicationId,
        true,
      );

      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'CREATE',
      );

      if (dto.symptomEntryId) {
        await this.assertSymptomOwnership(
          tx,
          medication.userId,
          dto.symptomEntryId,
        );
      }

      const zone = await preferenceTimeZone(tx, medication.userId);
      const started = requestDate('started', dto, zone);
      const ended = requestDate('ended', dto, zone) ?? null;

      if (!started) {
        throw new BadRequestException('A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it');
      }

      assertRecordDateOrder(started, ended, 'endedAt cannot be earlier than startedAt');

      const data: Prisma.MedicationReactionUncheckedCreateInput = {
        userId: medication.userId,
        medicationId: medication.id,
        symptomEntryId: dto.symptomEntryId ?? null,
        name: dto.name.trim(),
        description: this.normalizeText(dto.description),
        severity: dto.severity ?? null,
        ...recordDateColumns('started', started),
        ...recordDateColumns('ended', ended),
        ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
      };

      const reaction = await tx.medicationReaction.create({
        data,
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.CREATE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reaction.id,
          metadata: {
            operation: 'medication_reaction_reported',
            medicationId: medication.id,
            changedFields: [
              'name',
              'description',
              'severity',
              'startedAt',
              'endedAt',
              ...dateEditFields(dto, REACTION_DATES).sent.filter((field) => field.endsWith('On')),
              'symptomEntryId',
              'source',
              'verification',
            ].sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
            causality: 'PATIENT_REPORTED_ASSOCIATION_NOT_CONFIRMED',
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, reaction.id);

      return medicationReactionResponse(reaction);
    });
  }

  async listReactions(
    actorId: string,
    medicationId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const medication = await this.findMedication(
        tx,
        medicationId,
      );

      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'READ',
      );

      const rows = await tx.medicationReaction.findMany({
        where: {
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      return newestStartFirst(rows, 'started').map(medicationReactionResponse);
    });
  }

  async getReaction(
    actorId: string,
    medicationId: string,
    reactionId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const medication = await this.findMedication(
        tx,
        medicationId,
      );

      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'READ',
      );

      const reaction = await tx.medicationReaction.findFirst({
        where: {
          id: reactionId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!reaction) {
        throw new NotFoundException('Medication reaction not found');
      }

      return medicationReactionResponse(reaction);
    });
  }

  async updateReaction(
    actorId: string,
    medicationId: string,
    reactionId: string,
    dto: UpdateMedicationReactionDto,
  ) {
    const hasChanges =
      dto.name !== undefined ||
      dto.description !== undefined ||
      dto.severity !== undefined ||
      dto.symptomEntryId !== undefined ||
      dto.startedAt !== undefined ||
      dto.startedOn !== undefined ||
      dto.endedAt !== undefined ||
      dto.endedOn !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const medication = await this.findMedication(
        tx,
        medicationId,
        true,
      );

      // Ownership is checked before anything about the dose or reaction is looked up (M6.1 F-01).
      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'UPDATE',
      );

      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicationReaction"
        WHERE "id" = ${reactionId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication reaction not found');
      }

      const existing = await tx.medicationReaction.findFirst({
        where: {
          id: reactionId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!existing) {
        throw new NotFoundException('Medication reaction not found');
      }

      if (
        dto.symptomEntryId !== undefined &&
        dto.symptomEntryId !== null
      ) {
        await this.assertSymptomOwnership(
          tx,
          medication.userId,
          dto.symptomEntryId,
        );
      }

      const zone = await preferenceTimeZone(tx, medication.userId);
      const started = requestDate('started', dto, zone, storedDate(existing, 'started'));
      const ended = requestDate('ended', dto, zone, storedDate(existing, 'ended'));

      if (started === null) {
        throw new BadRequestException('A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it');
      }

      assertRecordDateOrder(
        started ?? storedDate(existing, 'started'),
        ended !== undefined ? ended : storedDate(existing, 'ended'),
        'endedAt cannot be earlier than startedAt',
      );

      const data: Prisma.MedicationReactionUncheckedUpdateInput = {
        ...(dto.name !== undefined
          ? { name: dto.name.trim() }
          : {}),
        ...(dto.description !== undefined
          ? { description: this.normalizeText(dto.description) }
          : {}),
        ...(dto.severity !== undefined
          ? { severity: dto.severity }
          : {}),
        ...(dto.symptomEntryId !== undefined
          ? { symptomEntryId: dto.symptomEntryId }
          : {}),
        ...(started !== undefined ? recordDateColumns('started', started) : {}),
        ...(ended !== undefined ? recordDateColumns('ended', ended) : {}),
      };

      // The edit lists name the date she sent, not the columns that hold it.
      const dates = dateEditFields(dto, REACTION_DATES);
      const editedFields = [...Object.keys(data).filter((field) => !dates.columns.includes(field)), ...dates.sent];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: editedFields,
      });

      const updated = await tx.medicationReaction.update({
        where: { id: reactionId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reactionId,
          metadata: {
            operation: 'medication_reaction_corrected',
            medicationId: medication.id,
            changedFields: [...editedFields].sort(),
            causality: 'PATIENT_REPORTED_ASSOCIATION_NOT_CONFIRMED',
          },
        },
        tx,
      );

      return medicationReactionResponse(updated);
    });
  }

  async deleteReaction(
    actorId: string,
    medicationId: string,
    reactionId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const medication = await this.findMedication(
        tx,
        medicationId,
        true,
      );

      // Ownership is checked before anything about the dose or reaction is looked up (M6.1 F-01).
      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'DELETE',
      );

      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicationReaction"
        WHERE "id" = ${reactionId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication reaction not found');
      }

      const existing = await tx.medicationReaction.findFirst({
        where: {
          id: reactionId,
          medicationId: medication.id,
          userId: medication.userId,
        },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException('Medication reaction not found');
      }

      await tx.medicationReaction.delete({
        where: { id: reactionId },
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reactionId,
          metadata: {
            operation: 'medication_reaction_deleted',
            medicationId: medication.id,
          },
        },
        tx,
      );

      return {
        id: reactionId,
        deleted: true,
      };
    });
  }
}
