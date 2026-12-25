
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  parseCalendarDate,
  serializeCalendarDate,
} from '../../common/utils/calendar-date.js';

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

import { CreateCycleRecordDto } from './dto/create-cycle-record.dto.js';
import { UpdateCycleRecordDto } from './dto/update-cycle-record.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { assertNotSetAside, auditRestoredByDeletion, setAsideFor } from '../duplicates/set-aside.js';

@Injectable()
export class CycleRecordsService {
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
  private toResponse<
  T extends StoredProvenance & RevisionColumns & {
    periodStart: Date;
    periodEnd: Date | null;
  },
>(record: T) {
  return withRevisionMarker({
    ...record,
    periodStart: serializeCalendarDate(record.periodStart)!,
    periodEnd: serializeCalendarDate(record.periodEnd),
  });
}

  private async authorizeCycleRecord(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    cycleRecordId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'CYCLE_RECORD',
      resourceId: cycleRecordId,
      action,
      requiredScope: 'REPRODUCTIVE_HEALTH',
      purpose: this.purposeFor(actorId, ownerId),
    });

    // Do not disclose whether another user's cycle record exists.
    if (!decision.authorized) {
      throw new NotFoundException('Cycle record not found');
    }
  }

  private assertDateOrder(
    periodStart: Date,
    periodEnd: Date | null,
  ): void {
    if (
      periodEnd !== null &&
      periodEnd.getTime() < periodStart.getTime()
    ) {
      throw new BadRequestException(
        'periodEnd cannot be earlier than periodStart',
      );
    }
  }

  async listMyCycleRecords(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'CYCLE_RECORD_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'REPRODUCTIVE_HEALTH',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException(
          'Unable to access reproductive health records',
        );
      }

      const records = await tx.cycleRecord.findMany({
        where: { userId },
        orderBy: [
          { periodStart: 'desc' },
          { id: 'desc' },
        ],
      });

      return records.map((record) => this.toResponse(record));
    });
  }

  async getCycleRecord(actorId: string, cycleRecordId: string) {
    return this.prisma.$transaction(async (tx) => {
      const cycleRecord = await tx.cycleRecord.findUnique({
        where: { id: cycleRecordId },
      });

      if (!cycleRecord) {
        throw new NotFoundException('Cycle record not found');
      }

      await this.authorizeCycleRecord(
        tx,
        actorId,
        cycleRecord.userId,
        cycleRecord.id,
        'READ',
      );

      return this.toResponse(cycleRecord);
    });
  }

  async createCycleRecord(
    userId: string,
    dto: CreateCycleRecordDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    return this.prisma.$transaction(async (tx) => {
      const periodStart = parseCalendarDate(
  dto.periodStart,
  'periodStart',
);

const periodEnd =
  dto.periodEnd == null
    ? null
    : parseCalendarDate(dto.periodEnd, 'periodEnd');
      

      this.assertDateOrder(periodStart, periodEnd);

      const cycleRecord = await tx.cycleRecord.create({
        data: {
          userId,
          periodStart,
          periodEnd,
          bleedingIntensity: dto.bleedingIntensity ?? null,
          cycleNotes: dto.cycleNotes?.trim() || null,

          // Provenance is assigned by the backend.
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });

      await this.authorizeCycleRecord(
        tx,
        userId,
        cycleRecord.userId,
        cycleRecord.id,
        'CREATE',
      );

      await this.auditService.record(
        {
          subjectId: cycleRecord.userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'CYCLE_RECORD',
          resourceId: cycleRecord.id,
          metadata: {
            operation: 'cycle_record_created',
            changedFields: Object.keys(dto).sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, cycleRecord.id);

      return this.toResponse(cycleRecord);
    });
  }

  async updateCycleRecord(
    actorId: string,
    cycleRecordId: string,
    dto: UpdateCycleRecordDto,
  ) {
    const hasChanges =
      dto.periodStart !== undefined ||
      dto.periodEnd !== undefined ||
      dto.bleedingIntensity !== undefined ||
      dto.cycleNotes !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent updates and deletes.
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "CycleRecord"
        WHERE "id" = ${cycleRecordId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Cycle record not found');
      }

      const existing = await tx.cycleRecord.findUnique({
        where: { id: cycleRecordId },
      });

      if (!existing) {
        throw new NotFoundException('Cycle record not found');
      }

      await this.authorizeCycleRecord(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );
      assertNotSetAside(existing);

      const nextPeriodStart =
  dto.periodStart !== undefined
    ? parseCalendarDate(dto.periodStart, 'periodStart')
    : existing.periodStart;

const nextPeriodEnd =
  dto.periodEnd !== undefined
    ? dto.periodEnd === null
      ? null
      : parseCalendarDate(dto.periodEnd, 'periodEnd')
    : existing.periodEnd;

      this.assertDateOrder(nextPeriodStart, nextPeriodEnd);

      const data: Prisma.CycleRecordUncheckedUpdateInput = {
        ...(dto.periodStart !== undefined
          ? { periodStart: nextPeriodStart }
          : {}),
        ...(dto.periodEnd !== undefined
          ? { periodEnd: nextPeriodEnd }
          : {}),
        ...(dto.bleedingIntensity !== undefined
          ? { bleedingIntensity: dto.bleedingIntensity }
          : {}),
        ...(dto.cycleNotes !== undefined
          ? { cycleNotes: dto.cycleNotes?.trim() || null }
          : {}),
      };

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: Object.keys(data),
      });

      const updated = await tx.cycleRecord.update({
        where: { id: cycleRecordId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'CYCLE_RECORD',
          resourceId: cycleRecordId,
          metadata: {
            operation: 'cycle_record_updated',
            changedFields: Object.keys(data).sort(),
          },
        },
        tx,
      );

      return this.toResponse(updated);
    });
  }

  async deleteCycleRecord(actorId: string, cycleRecordId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "CycleRecord"
        WHERE "id" = ${cycleRecordId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Cycle record not found');
      }

      const existing = await tx.cycleRecord.findUnique({
        where: { id: cycleRecordId },
      });

      if (!existing) {
        throw new NotFoundException('Cycle record not found');
      }

      await this.authorizeCycleRecord(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'DELETE',
      );

      await recordOfflineChange(tx, 'DELETE', existing);
      const restored = await setAsideFor(tx, 'PERIOD', [cycleRecordId]);
      await tx.cycleRecord.delete({
        where: { id: cycleRecordId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'CYCLE_RECORD',
          resourceId: cycleRecordId,
          metadata: {
            operation: 'cycle_record_deleted',
          },
        },
        tx,
      );

      await auditRestoredByDeletion(tx, this.auditService, 'PERIOD', actorId, restored);


      return {
        id: cycleRecordId,
        deleted: true,
      };
    });
  }
}
