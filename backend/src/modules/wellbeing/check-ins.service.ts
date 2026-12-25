import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma, type StressLevel, type WellbeingKind } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateCheckInDto, UpdateCheckInDto } from './dto/check-in.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { assertDayOrTime, authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

/** Stress takes a level; the others take a 1 to 5 rating. Nothing is derived from either. */
function assertRating(kind: WellbeingKind, rating: number | null, stressLevel: StressLevel | null): void {
  const right = kind === 'STRESS' ? stressLevel !== null && rating === null : rating !== null && stressLevel === null;
  if (!right) {
    throw new BadRequestException(kind === 'STRESS' ? 'STRESS takes a stressLevel and no rating' : `${kind} takes a rating from 1 to 5 and no stressLevel`);
  }
}

const DATES = ['occurred'] as const;
const TIME_REQUIRED = 'A day or time is required: send occurredAt, or occurredOn with precision DAY';

export function wellbeingCheckInResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'WellbeingCheckIn', DATES));
}

@Injectable()
export class CheckInsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Her own check-ins, or, with an explicit WELLBEING share for clinical care, another woman's. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'WellbeingCheckIn', actorId, ownerId);
      const page = await logPageIds(tx, 'WellbeingCheckIn', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.wellbeingCheckIn.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(wellbeingCheckInResponse), nextCursor: page.nextCursor };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.wellbeingCheckIn.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Check-in not found');
      await authorizeLogEntry(this.accessControl, tx, 'WellbeingCheckIn', actorId, entry, 'READ');
      return wellbeingCheckInResponse(entry);
    });
  }

  /**
   * `within`: a transaction the caller already holds, so that the record and what the caller writes beside it stand or
   * fall together (M8.3). Without it the record is made in a transaction of its own, as before.
   */
  async create(userId: string, dto: CreateCheckInDto, channel: LogChannel, claim?: IdempotencyClaim, within?: Prisma.TransactionClient) {
    const run = async (tx: Prisma.TransactionClient) => {
      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, userId));
      if (!occurred) throw new BadRequestException(TIME_REQUIRED);
      assertDayOrTime(occurred);
      assertRating(dto.kind, dto.rating ?? null, dto.stressLevel ?? null);

      const provenance = logProvenance(channel);
      const entry = await tx.wellbeingCheckIn.create({
        data: {
          userId,
          kind: dto.kind,
          rating: dto.rating ?? null,
          stressLevel: dto.stressLevel ?? null,
          note: dto.note?.trim() || null,
          ...recordDateColumns('occurred', occurred),
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'WellbeingCheckIn', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'check_in_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await recordIdempotency(tx, claim, entry.id);
      return wellbeingCheckInResponse(entry);
    };
    return within ? run(within) : this.prisma.$transaction(run);
  }

  async update(actorId: string, id: string, dto: UpdateCheckInDto) {
    const changes = ['kind', 'rating', 'stressLevel', 'note', 'occurredAt', 'occurredOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'WellbeingCheckIn', id);
      const existing = await tx.wellbeingCheckIn.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'WellbeingCheckIn', actorId, existing, 'UPDATE');

      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, existing.userId), storedDate(existing, 'occurred'));
      if (occurred === null) throw new BadRequestException(TIME_REQUIRED);
      if (occurred !== undefined) assertDayOrTime(occurred);
      const dates = dateEditFields(dto, DATES);
      // The rule applies to the check-in as it would be after the edit.
      assertRating(
        dto.kind ?? existing.kind,
        dto.rating !== undefined ? dto.rating : existing.rating,
        dto.stressLevel !== undefined ? dto.stressLevel : existing.stressLevel,
      );
      const data: Prisma.WellbeingCheckInUncheckedUpdateInput = {
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
        ...(dto.stressLevel !== undefined ? { stressLevel: dto.stressLevel } : {}),
        ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
        ...(occurred !== undefined ? recordDateColumns('occurred', occurred) : {}),
      };
      const userFields = [...Object.keys(data).filter((field) => !dates.columns.includes(field)), ...dates.sent];
      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.wellbeingCheckIn.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'check_in_updated', { changedFields: [...userFields].sort() });
      return wellbeingCheckInResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'WellbeingCheckIn', id);
      const existing = await tx.wellbeingCheckIn.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'WellbeingCheckIn', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.wellbeingCheckIn.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'check_in_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('WellbeingCheckIn'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
