
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  MedicationDoseStatus,
  MedicationFrequencyType,
  Prisma,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { resolveReportedDose } from './dose-coding.js';
import { certainlyAfter, certainlyBefore, storedDate } from '../health-records/record-dates.js';
import { CreateMedicationDoseDto } from './dto/create-medication-dose.dto.js';
import { UpdateMedicationDoseDto } from './dto/update-medication-dose.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';

/** Typed response mapper for a medication dose log (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function medicationDoseResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(row);
}

@Injectable()
export class MedicationDosesService {
  private static readonly FUTURE_CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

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

  private parseDate(
    value: string | null | undefined,
    fieldName: string,
  ): Date | null {
    if (value === undefined || value === null) {
      return null;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${fieldName} is invalid`);
    }

    return date;
  }

  private assertNotFuture(
    date: Date | null,
    fieldName: string,
  ): void {
    if (!date) {
      return;
    }

    const latestAcceptedTime =
      Date.now() + MedicationDosesService.FUTURE_CLOCK_TOLERANCE_MS;

    if (date.getTime() > latestAcceptedTime) {
      throw new BadRequestException(
        `${fieldName} cannot be in the future`,
      );
    }
  }

  private normalizeNotes(
    value: string | null | undefined,
  ): string | null | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (value === null) {
      return null;
    }

    return value.trim() || null;
  }

  private validateDoseState(
    status: MedicationDoseStatus,
    takenAt: Date | null,
    scheduledFor: Date | null,
    hasSchedule: boolean,
    isAsNeededSchedule: boolean,
  ): void {
    if (status === MedicationDoseStatus.TAKEN && !takenAt) {
      throw new BadRequestException(
        'takenAt is required when dose status is TAKEN',
      );
    }

    if (
      status !== MedicationDoseStatus.TAKEN &&
      takenAt !== null
    ) {
      throw new BadRequestException(
        'takenAt must be null unless dose status is TAKEN',
      );
    }

    if (!hasSchedule) {
      if (scheduledFor !== null) {
        throw new BadRequestException(
          'scheduledFor requires a scheduleId',
        );
      }

      if (status !== MedicationDoseStatus.TAKEN) {
        throw new BadRequestException(
          'Unscheduled dose entries must represent a dose actually taken',
        );
      }

      return;
    }

    if (isAsNeededSchedule) {
      if (scheduledFor !== null) {
        throw new BadRequestException(
          'As-needed schedules do not have scheduled occurrences',
        );
      }

      if (status !== MedicationDoseStatus.TAKEN) {
        throw new BadRequestException(
          'As-needed dose entries must represent a dose actually taken',
        );
      }

      return;
    }

    if (!scheduledFor) {
      throw new BadRequestException(
        'scheduledFor is required for a scheduled dose',
      );
    }
  }

  private validateOccurrenceWindow(
    scheduledFor: Date,
    schedule: {
      startsAt: Date;
      endsAt: Date | null;
    },
    medication: {
      startedAt: Date | null;
      endedAt: Date | null;
    },
  ): void {
    if (scheduledFor < schedule.startsAt) {
      throw new BadRequestException(
        'scheduledFor cannot be earlier than the schedule start',
      );
    }

    if (schedule.endsAt && scheduledFor > schedule.endsAt) {
      throw new BadRequestException(
        'scheduledFor cannot be later than the schedule end',
      );
    }

    // Refused only when certainly outside (D7): a start or end known to a day, month or year bounds it by that whole period.
    if (certainlyBefore(scheduledFor, storedDate(medication, 'started'))) {
      throw new BadRequestException(
        'scheduledFor cannot be earlier than the medication start',
      );
    }

    if (certainlyAfter(scheduledFor, storedDate(medication, 'ended'))) {
      throw new BadRequestException(
        'scheduledFor cannot be later than the medication end',
      );
    }
  }

  private async findOwnedSchedule(
    tx: Prisma.TransactionClient,
    medication: {
      id: string;
      userId: string;
      startedAt: Date | null;
      endedAt: Date | null;
    },
    scheduleId: string,
  ) {
    const schedule = await tx.medicationSchedule.findFirst({
      where: {
        id: scheduleId,
        medicationId: medication.id,
        userId: medication.userId,
      },
    });

    if (!schedule) {
      throw new BadRequestException(
        'scheduleId must reference a schedule belonging to this medication and owner',
      );
    }

    return schedule;
  }

  async recordDose(
    actorId: string,
    medicationId: string,
    dto: CreateMedicationDoseDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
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

        const takenAt = this.parseDate(dto.takenAt, 'takenAt');
        const scheduledFor = this.parseDate(
          dto.scheduledFor,
          'scheduledFor',
        );

        this.assertNotFuture(takenAt, 'takenAt');
        this.assertNotFuture(scheduledFor, 'scheduledFor');

        let schedule: Awaited<
          ReturnType<typeof this.findOwnedSchedule>
        > | null = null;

        if (dto.scheduleId) {
          schedule = await this.findOwnedSchedule(
            tx,
            medication,
            dto.scheduleId,
          );
        }

        const isAsNeededSchedule =
          schedule?.frequencyType ===
          MedicationFrequencyType.AS_NEEDED;

        this.validateDoseState(
          dto.status,
          takenAt,
          scheduledFor,
          schedule !== null,
          isAsNeededSchedule,
        );

        if (schedule && scheduledFor) {
          this.validateOccurrenceWindow(
            scheduledFor,
            schedule,
            medication,
          );
        }

        const reported = resolveReportedDose(dto);

        if (reported?.reportedDoseAmount && dto.status !== MedicationDoseStatus.TAKEN) {
          throw new BadRequestException('A reported dose can be recorded only for a dose that was taken');
        }

        const data: Prisma.MedicationDoseLogUncheckedCreateInput = {
          userId: medication.userId,
          medicationId: medication.id,
          scheduleId: schedule?.id ?? null,
          status: dto.status,
          scheduledFor,
          takenAt,
          notes: this.normalizeNotes(dto.notes) ?? null,
          ...reported,
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        };

        const doseLog = await tx.medicationDoseLog.create({
          data,
        });

        await this.auditService.record(
          {
            subjectId: medication.userId,
            actorId,
            action: AuditAction.CREATE,
            resourceType: 'MEDICATION_DOSE_LOG',
            resourceId: doseLog.id,
            metadata: {
              operation: 'medication_dose_recorded',
              medicationId: medication.id,
              scheduleId: schedule?.id ?? null,
              status: dto.status,
              changedFields: [
                'status',
                'scheduleId',
                'scheduledFor',
                'takenAt',
                ...(dto.notes !== undefined ? ['notes'] : []),
                ...(reported ? ['reportedDoseAmount', 'reportedDoseUnit'] : []),
              ].sort(),
            },
          },
          tx,
        );

        await recordIdempotency(tx, claim, doseLog.id);

        return medicationDoseResponse(doseLog);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A dose has already been recorded for this scheduled occurrence',
        );
      }

      throw error;
    }
  }

  /**
   * "Missed", written by FEMME because a reminder she asked to have recorded went unanswered (M8.2, MED-033, D7). Marked
   * as the system's and unverified, never over a dose already recorded. This stays the only writer of dose logs.
   */
  async recordMissedBySystem(input: { userId: string; medicationId: string; scheduleId: string; scheduledFor: Date }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Medication" WHERE "id" = ${input.medicationId} FOR UPDATE`;
      if (await tx.medicationDoseLog.count({ where: { scheduleId: input.scheduleId, scheduledFor: input.scheduledFor } })) return false;
      const doseLog = await tx.medicationDoseLog.create({
        data: { ...input, status: MedicationDoseStatus.MISSED, takenAt: null, notes: null, ...WORKFLOW_PROVENANCE.systemCalculation },
      });
      await this.auditService.record(
        {
          subjectId: input.userId,
          actorId: null,
          action: AuditAction.CREATE,
          resourceType: 'MEDICATION_DOSE_LOG',
          resourceId: doseLog.id,
          metadata: { operation: 'medication_dose_missed_not_confirmed', medicationId: input.medicationId, scheduleId: input.scheduleId },
        },
        tx,
      );
      return true;
    });
  }

  async listDoseLogs(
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

      return (await tx.medicationDoseLog.findMany({
        where: {
          medicationId: medication.id,
          userId: medication.userId,
        },
        orderBy: [
          { recordedAt: 'desc' },
          { id: 'desc' },
        ],
      })).map(medicationDoseResponse);
    });
  }

  async getDoseLog(
    actorId: string,
    medicationId: string,
    doseLogId: string,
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

      const doseLog = await tx.medicationDoseLog.findFirst({
        where: {
          id: doseLogId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!doseLog) {
        throw new NotFoundException('Medication dose not found');
      }

      return medicationDoseResponse(doseLog);
    });
  }

  async correctDoseLog(
    actorId: string,
    medicationId: string,
    doseLogId: string,
    dto: UpdateMedicationDoseDto,
  ) {
    const hasChanges =
      dto.status !== undefined ||
      dto.takenAt !== undefined ||
      dto.notes !== undefined ||
      dto.reportedDoseAmount !== undefined ||
      dto.reportedDoseUnit !== undefined;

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
        FROM "MedicationDoseLog"
        WHERE "id" = ${doseLogId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication dose not found');
      }

      const existing = await tx.medicationDoseLog.findFirst({
        where: {
          id: doseLogId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!existing) {
        throw new NotFoundException('Medication dose not found');
      }

      const status = dto.status ?? existing.status;

      const takenAt =
        dto.takenAt !== undefined
          ? this.parseDate(dto.takenAt, 'takenAt')
          : existing.takenAt;

      this.assertNotFuture(takenAt, 'takenAt');

      if (
        status === MedicationDoseStatus.TAKEN &&
        !takenAt
      ) {
        throw new BadRequestException(
          'takenAt is required when dose status is TAKEN',
        );
      }

      if (
        status !== MedicationDoseStatus.TAKEN &&
        takenAt !== null
      ) {
        throw new BadRequestException(
          'takenAt must be null unless dose status is TAKEN',
        );
      }

      if (
        existing.scheduleId &&
        existing.scheduledFor === null
      ) {
        const schedule = await tx.medicationSchedule.findUnique({
          where: { id: existing.scheduleId },
          select: { frequencyType: true },
        });

        if (
          schedule?.frequencyType ===
            MedicationFrequencyType.AS_NEEDED &&
          status !== MedicationDoseStatus.TAKEN
        ) {
          throw new BadRequestException(
            'As-needed dose entries must represent a dose actually taken',
          );
        }
      }

      const reported = resolveReportedDose(dto);
      const hasReportedDose = reported
        ? reported.reportedDoseAmount !== null
        : Boolean(existing.reportedDoseAmount);

      if (hasReportedDose && status !== MedicationDoseStatus.TAKEN) {
        throw new BadRequestException(
          'A reported dose can be recorded only for a dose that was taken: clear the reported dose when changing the status',
        );
      }

      const data: Prisma.MedicationDoseLogUncheckedUpdateInput = {
        ...(dto.status !== undefined ? { status } : {}),
        ...reported,
        ...(dto.takenAt !== undefined ? { takenAt } : {}),
        ...(dto.notes !== undefined
          ? { notes: this.normalizeNotes(dto.notes) }
          : {}),
      };

      // The unit code is derived from what she reported, so the edit list names her fields.
      const editedFields = [
        ...Object.keys(data).filter((field) => field !== 'reportedDoseAmount' && field !== 'reportedDoseUnitCode'),
        ...(reported ? ['reportedDoseAmount', 'reportedDoseUnit'] : []),
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: editedFields,
      });

      const updated = await tx.medicationDoseLog.update({
        where: { id: doseLogId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICATION_DOSE_LOG',
          resourceId: doseLogId,
          metadata: {
            operation: 'medication_dose_corrected',
            medicationId: medication.id,
            changedFields: [...editedFields].sort(),
          },
        },
        tx,
      );

      return medicationDoseResponse(updated);
    });
  }

  /**
   * Deletes a dose entry (HDF-013 delete, M2.2). Its revisions are removed by
   * the database; a content-free audit event remains.
   */
  async deleteDoseLog(
    actorId: string,
    medicationId: string,
    doseLogId: string,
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
        FROM "MedicationDoseLog"
        WHERE "id" = ${doseLogId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication dose not found');
      }

      const existing = await tx.medicationDoseLog.findFirst({
        where: {
          id: doseLogId,
          medicationId: medication.id,
          userId: medication.userId,
        },
        select: { id: true, revision: true },
      });

      if (!existing) {
        throw new NotFoundException('Medication dose not found');
      }

      await recordOfflineChange(tx, 'DELETE', existing);

      await tx.medicationDoseLog.delete({
        where: { id: doseLogId },
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICATION_DOSE_LOG',
          resourceId: doseLogId,
          metadata: {
            operation: 'medication_dose_deleted',
            medicationId: medication.id,
          },
        },
        tx,
      );

      return {
        id: doseLogId,
        deleted: true,
      };
    });
  }
}
