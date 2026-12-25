
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  MedicationFrequencyType,
  MedicationStatus,
  Prisma,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateMedicationScheduleDto } from './dto/create-medication-schedule.dto.js';
import { UpdateMedicationScheduleDto } from './dto/update-medication-schedule.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';

type ScheduleConfiguration = {
  frequencyType: MedicationFrequencyType;
  timesOfDay: string[];
  daysOfWeek: number[];
  intervalDays: number | null;
  startsAt: Date;
  endsAt: Date | null;
  timezone: string;
};

/** Typed response mapper for a medication schedule (M2.6, TD-39, ADR-055): the row with its provenance and revision markers. */
export function medicationScheduleResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(row);
}

@Injectable()
export class MedicationSchedulesService {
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
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Medication"
        WHERE "id" = ${medicationId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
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

  private validateTimezone(timezone: string): void {
    try {
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
      }).format(new Date());
    } catch {
      throw new BadRequestException(
        'timezone must be a valid IANA timezone',
      );
    }
  }

  private validateConfiguration(
    config: ScheduleConfiguration,
  ): void {
    const {
      frequencyType,
      timesOfDay,
      daysOfWeek,
      intervalDays,
      startsAt,
      endsAt,
      timezone,
    } = config;

    this.validateTimezone(timezone);

    if (endsAt && endsAt < startsAt) {
      throw new BadRequestException(
        'endsAt cannot be earlier than startsAt',
      );
    }

    if (new Set(timesOfDay).size !== timesOfDay.length) {
      throw new BadRequestException(
        'timesOfDay cannot contain duplicate times',
      );
    }

    if (new Set(daysOfWeek).size !== daysOfWeek.length) {
      throw new BadRequestException(
        'daysOfWeek cannot contain duplicate weekdays',
      );
    }

    if (daysOfWeek.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
      throw new BadRequestException(
        'daysOfWeek must contain ISO weekday values between 1 and 7',
      );
    }

    const requiresTimes: MedicationFrequencyType[] = [
    MedicationFrequencyType.DAILY,
    MedicationFrequencyType.WEEKLY,
    MedicationFrequencyType.SELECTED_DAYS,
    MedicationFrequencyType.EVERY_N_DAYS,
    ];
    if (
      requiresTimes.includes(frequencyType) &&
      timesOfDay.length === 0
    ) {
      throw new BadRequestException(
        `${frequencyType} requires at least one timeOfDay`,
      );
    }

    switch (frequencyType) {
      case MedicationFrequencyType.ONCE:
        if (
          timesOfDay.length !== 0 ||
          daysOfWeek.length !== 0 ||
          intervalDays !== null
        ) {
          throw new BadRequestException(
            'ONCE uses startsAt as its exact occurrence and does not accept recurring times, weekdays or intervals',
          );
        }
        break;

      case MedicationFrequencyType.DAILY:
        if (daysOfWeek.length !== 0 || intervalDays !== null) {
          throw new BadRequestException(
            'DAILY does not accept weekdays or intervalDays',
          );
        }
        break;

      case MedicationFrequencyType.WEEKLY:
        if (daysOfWeek.length !== 1 || intervalDays !== null) {
          throw new BadRequestException(
            'WEEKLY requires exactly one weekday and no intervalDays',
          );
        }
        break;

      case MedicationFrequencyType.SELECTED_DAYS:
        if (daysOfWeek.length === 0 || intervalDays !== null) {
          throw new BadRequestException(
            'SELECTED_DAYS requires at least one weekday and no intervalDays',
          );
        }
        break;

      case MedicationFrequencyType.EVERY_N_DAYS:
        if (
          daysOfWeek.length !== 0 ||
          intervalDays === null ||
          !Number.isInteger(intervalDays) ||
          intervalDays < 2 ||
          intervalDays > 365
        ) {
          throw new BadRequestException(
            'EVERY_N_DAYS requires intervalDays between 2 and 365 and no weekdays',
          );
        }
        break;

      case MedicationFrequencyType.AS_NEEDED:
        if (
          timesOfDay.length !== 0 ||
          daysOfWeek.length !== 0 ||
          intervalDays !== null
        ) {
          throw new BadRequestException(
            'AS_NEEDED does not accept fixed times, weekdays or intervalDays',
          );
        }
        break;

      default:
        throw new BadRequestException('Unsupported medication frequency');
    }
  }

  private normalizeInstructions(
    value: string | null | undefined,
  ): string | null {
    if (value === undefined || value === null) {
      return null;
    }

    return value.trim() || null;
  }

  async createSchedule(
    actorId: string,
    medicationId: string,
    dto: CreateMedicationScheduleDto,
    claim?: IdempotencyClaim,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize schedule creation with medication lifecycle changes.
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

      if (medication.status !== MedicationStatus.ACTIVE) {
        throw new BadRequestException(
          'Schedules can only be created for active medications',
        );
      }

      const startsAt = this.parseDate(dto.startsAt, 'startsAt')!;
      const endsAt = this.parseDate(dto.endsAt, 'endsAt');

      const timesOfDay = [...(dto.timesOfDay ?? [])].sort();
      const daysOfWeek = [...(dto.daysOfWeek ?? [])].sort(
        (a, b) => a - b,
      );

      const intervalDays = dto.intervalDays ?? null;

      const config: ScheduleConfiguration = {
        frequencyType: dto.frequencyType,
        timesOfDay,
        daysOfWeek,
        intervalDays,
        startsAt,
        endsAt,
        timezone: dto.timezone.trim(),
      };

      this.validateConfiguration(config);

      const schedule = await tx.medicationSchedule.create({
        data: {
          userId: medication.userId,
          medicationId: medication.id,
          frequencyType: config.frequencyType,
          timesOfDay: config.timesOfDay,
          daysOfWeek: config.daysOfWeek,
          intervalDays: config.intervalDays,
          startsAt: config.startsAt,
          endsAt: config.endsAt,
          timezone: config.timezone,
          instructions: this.normalizeInstructions(dto.instructions),
          isActive: true,
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        },
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.CREATE,
          resourceType: 'MEDICATION_SCHEDULE',
          resourceId: schedule.id,
          metadata: {
            operation: 'medication_schedule_created',
            medicationId: medication.id,
            changedFields: [
              'frequencyType',
              'timesOfDay',
              'daysOfWeek',
              'intervalDays',
              'startsAt',
              'endsAt',
              'timezone',
              'instructions',
              'isActive',
            ],
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, schedule.id);

      return medicationScheduleResponse(schedule);
    });
  }

  async listSchedules(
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

      return (await tx.medicationSchedule.findMany({
        where: {
          medicationId: medication.id,
          userId: medication.userId,
        },
        orderBy: [
          { startsAt: 'desc' },
          { id: 'desc' },
        ],
      })).map(medicationScheduleResponse);
    });
  }

  async getSchedule(
    actorId: string,
    medicationId: string,
    scheduleId: string,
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

      const schedule = await tx.medicationSchedule.findFirst({
        where: {
          id: scheduleId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!schedule) {
        throw new NotFoundException('Medication schedule not found');
      }

      return medicationScheduleResponse(schedule);
    });
  }

  async updateSchedule(
    actorId: string,
    medicationId: string,
    scheduleId: string,
    dto: UpdateMedicationScheduleDto,
  ) {
    const mutableFields = [
      'frequencyType',
      'timesOfDay',
      'daysOfWeek',
      'intervalDays',
      'startsAt',
      'endsAt',
      'timezone',
      'instructions',
      'isActive',
    ] as const;

    const hasChanges = mutableFields.some(
      (field) => dto[field] !== undefined,
    );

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

      await this.authorizeMedication(
        tx,
        actorId,
        medication,
        'UPDATE',
      );

      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicationSchedule"
        WHERE "id" = ${scheduleId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication schedule not found');
      }

      const existing = await tx.medicationSchedule.findFirst({
        where: {
          id: scheduleId,
          medicationId: medication.id,
          userId: medication.userId,
        },
      });

      if (!existing) {
        throw new NotFoundException('Medication schedule not found');
      }

      const frequencyType =
        dto.frequencyType ?? existing.frequencyType;

      const timesOfDay = [
        ...(dto.timesOfDay ?? existing.timesOfDay),
      ].sort();

      const daysOfWeek = [
        ...(dto.daysOfWeek ?? existing.daysOfWeek),
      ].sort((a, b) => a - b);

      const intervalDays =
        dto.intervalDays !== undefined
          ? dto.intervalDays
          : existing.intervalDays;

      const startsAt =
        dto.startsAt !== undefined && dto.startsAt !== null
          ? this.parseDate(dto.startsAt, 'startsAt')!
          : existing.startsAt;

      const endsAt =
        dto.endsAt !== undefined
          ? this.parseDate(dto.endsAt, 'endsAt')
          : existing.endsAt;

      const timezone =
        dto.timezone !== undefined
          ? dto.timezone.trim()
          : existing.timezone;

      const isActive = dto.isActive ?? existing.isActive;

      const config: ScheduleConfiguration = {
        frequencyType,
        timesOfDay,
        daysOfWeek,
        intervalDays,
        startsAt,
        endsAt,
        timezone,
      };

      this.validateConfiguration(config);

      if (
        isActive &&
        medication.status !== MedicationStatus.ACTIVE
      ) {
        throw new BadRequestException(
          'A schedule cannot be activated for a non-active medication',
        );
      }

      const data: Prisma.MedicationScheduleUncheckedUpdateInput = {
        ...(dto.frequencyType !== undefined
          ? { frequencyType }
          : {}),
        ...(dto.timesOfDay !== undefined
          ? { timesOfDay }
          : {}),
        ...(dto.daysOfWeek !== undefined
          ? { daysOfWeek }
          : {}),
        ...(dto.intervalDays !== undefined
          ? { intervalDays }
          : {}),
        ...(dto.startsAt !== undefined
          ? { startsAt }
          : {}),
        ...(dto.endsAt !== undefined
          ? { endsAt }
          : {}),
        ...(dto.timezone !== undefined
          ? { timezone }
          : {}),
        ...(dto.instructions !== undefined
          ? { instructions: this.normalizeInstructions(dto.instructions) }
          : {}),
        ...(dto.isActive !== undefined
          ? { isActive }
          : {}),
      };

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: Object.keys(data),
        statusFields: ['isActive', 'endsAt'],
      });

      const updated = await tx.medicationSchedule.update({
        where: { id: scheduleId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICATION_SCHEDULE',
          resourceId: scheduleId,
          metadata: {
            operation: 'medication_schedule_updated',
            medicationId: medication.id,
            changedFields: Object.keys(data).sort(),
          },
        },
        tx,
      );

      return medicationScheduleResponse(updated);
    });
  }

  async deleteSchedule(
    actorId: string,
    medicationId: string,
    scheduleId: string,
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
        'DELETE',
      );

      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "MedicationSchedule"
        WHERE "id" = ${scheduleId}
          AND "medicationId" = ${medication.id}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Medication schedule not found');
      }

      const existing = await tx.medicationSchedule.findFirst({
        where: {
          id: scheduleId,
          medicationId: medication.id,
          userId: medication.userId,
        },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException('Medication schedule not found');
      }

      await tx.medicationSchedule.delete({
        where: { id: scheduleId },
      });

      await this.auditService.record(
        {
          subjectId: medication.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICATION_SCHEDULE',
          resourceId: scheduleId,
          metadata: {
            operation: 'medication_schedule_deleted',
            medicationId: medication.id,
          },
        },
        tx,
      );

      return {
        id: scheduleId,
        deleted: true,
      };
    });
  }
}
