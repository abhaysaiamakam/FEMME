import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateBleedingDayDto, ListBleedingDaysDto, UpdateBleedingDayDto } from './dto/bleeding-day.dto.js';

const HOUR_MS = 3_600_000;

export function bleedingDayResponse<R extends StoredProvenance & RevisionColumns & { day: Date }>(row: R) {
  return withRevisionMarker({ ...row, day: serializeCalendarDate(row.day)! });
}

/**
 * Her bleeding intensity per day (M7.4, REP-005). A record of what she saw: it never creates, extends or ends a period,
 * nothing is derived from it and no analysis reads it. The answer to a write is checked by the safety rules (M3.4, D2).
 */
@Injectable()
export class BleedingDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(actorId: string, ownerId: string, query: ListBleedingDaysDto) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.decide(tx, actorId, ownerId, 'BLEEDING_DAY_COLLECTION', ownerId, 'READ');
      if (!decision.authorized) throw new ForbiddenException('Unable to access bleeding records');
      const before = query.before === undefined ? null : parseCalendarDate(query.before, 'before');
      const limit = query.limit ?? 50;
      // One entry per day, so the day itself is a complete page cursor.
      const rows = await tx.bleedingDay.findMany({ where: { userId: ownerId, ...(before ? { day: { lt: before } } : {}) }, orderBy: { day: 'desc' }, take: limit + 1 });
      const data = rows.slice(0, limit).map(bleedingDayResponse);
      return { data, nextBefore: rows.length > limit ? data[data.length - 1].day : null };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.bleedingDay.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Bleeding record not found');
      await this.authorizeEntry(tx, actorId, entry, 'READ');
      return bleedingDayResponse(entry);
    });
  }

  async create(userId: string, dto: CreateBleedingDayDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.recordedDay(dto.day);
    return this.onePerDay(() =>
      this.prisma.$transaction(async (tx) => {
        const entry = await tx.bleedingDay.create({
          data: { userId, day, intensity: dto.intensity, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) },
        });
        await this.authorizeEntry(tx, userId, entry, 'CREATE');
        await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'bleeding_day_created', { changedFields: ['day', 'intensity'] });
        await recordIdempotency(tx, claim, entry.id);
        return bleedingDayResponse(entry);
      }),
    );
  }

  async update(actorId: string, id: string, dto: UpdateBleedingDayDto) {
    if (dto.day === undefined && dto.intensity === undefined) throw new BadRequestException('At least one field must be supplied');
    const day = dto.day === undefined ? undefined : this.recordedDay(dto.day);

    return this.onePerDay(() =>
      this.prisma.$transaction(async (tx) => {
        const existing = await this.locked(tx, id);
        await this.authorizeEntry(tx, actorId, existing, 'UPDATE');
        const data: Prisma.BleedingDayUncheckedUpdateInput = {
          ...(day !== undefined ? { day } : {}),
          ...(dto.intensity !== undefined ? { intensity: dto.intensity } : {}),
        };
        const changedFields = Object.keys(data);
        await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields });
        const updated = await tx.bleedingDay.update({ where: { id }, data });
        await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'bleeding_day_updated', { changedFields: changedFields.sort() });
        return bleedingDayResponse(updated);
      }),
    );
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.locked(tx, id);
      await this.authorizeEntry(tx, actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.bleedingDay.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'bleeding_day_deleted');
      return { id, deleted: true };
    });
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth (refused only when certainly wrong). */
  private recordedDay(value: string): Date {
    const day = parseCalendarDate(value, 'day');
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('day must not be before 1900');
    const latest = new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10);
    if (value > latest) throw new BadRequestException('day must not be in the future');
    return day;
  }

  /** A second entry for a day is a conflict, not a duplicate: she edits the one that exists. */
  private async onePerDay<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta ?? {}).includes('day')) {
        throw new ConflictException('There is already a bleeding record for this day');
      }
      throw error;
    }
  }

  private async locked(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BleedingDay" WHERE "id" = ${id} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Bleeding record not found');
    return tx.bleedingDay.findUniqueOrThrow({ where: { id } });
  }

  private decide(tx: Prisma.TransactionClient, actorId: string, ownerId: string, resourceType: string, resourceId: string, action: AuthorizationAction) {
    return this.accessControl.authorize(tx, {
      actorId, ownerId, resourceType, resourceId, action,
      requiredScope: 'REPRODUCTIVE_HEALTH',
      purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
    });
  }

  private async authorizeEntry(tx: Prisma.TransactionClient, actorId: string, entry: { id: string; userId: string }, action: AuthorizationAction): Promise<void> {
    const decision = await this.decide(tx, actorId, entry.userId, 'BLEEDING_DAY', entry.id, action);
    // Never says that somebody else's record exists.
    if (!decision.authorized) throw new NotFoundException('Bleeding record not found');
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record({ subjectId, actorId, action, resourceType: 'BLEEDING_DAY', resourceId, metadata: { operation, ...metadata } }, tx);
  }
}
