import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { assertRecordDateOrder, dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateSleepEntryDto, UpdateSleepEntryDto } from './dto/sleep-entry.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { assertDurationFits, authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

const DATES = ['started', 'ended'] as const;
const START_REQUIRED = 'A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it';
const CONTENT_REQUIRED = 'A sleep entry needs at least one of: when it ended, how long it was, or how she slept';

export function sleepEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'SleepEntry', DATES));
}

@Injectable()
export class SleepEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Her own entries, or, with an explicit LIFESTYLE share for clinical care, another woman's. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'SleepEntry', actorId, ownerId);
      const page = await logPageIds(tx, 'SleepEntry', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.sleepEntry.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(sleepEntryResponse), nextCursor: page.nextCursor };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.sleepEntry.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Sleep entry not found');
      await authorizeLogEntry(this.accessControl, tx, 'SleepEntry', actorId, entry, 'READ');
      return sleepEntryResponse(entry);
    });
  }

  async create(userId: string, dto: CreateSleepEntryDto, channel: LogChannel, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      const zone = await preferenceTimeZone(tx, userId);
      const started = requestDate('started', dto, zone);
      if (!started) throw new BadRequestException(START_REQUIRED);
      const ended = requestDate('ended', dto, zone) ?? null;
      const duration = dto.durationMinutes ?? null;
      const quality = dto.quality ?? null;
      if (!ended && duration === null && quality === null) throw new BadRequestException(CONTENT_REQUIRED);
      assertRecordDateOrder(started, ended, 'endedAt cannot be earlier than startedAt');
      assertDurationFits(started, ended, duration);

      const provenance = logProvenance(channel);
      const entry = await tx.sleepEntry.create({
        data: {
          userId,
          ...recordDateColumns('started', started),
          ...recordDateColumns('ended', ended),
          durationMinutes: duration,
          quality,
          note: dto.note?.trim() || null,
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'SleepEntry', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'sleep_entry_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await recordIdempotency(tx, claim, entry.id);
      return sleepEntryResponse(entry);
    });
  }

  async update(actorId: string, id: string, dto: UpdateSleepEntryDto) {
    const changes = ['durationMinutes', 'quality', 'note', 'startedAt', 'startedOn', 'endedAt', 'endedOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'SleepEntry', id);
      const existing = await tx.sleepEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'SleepEntry', actorId, existing, 'UPDATE');

      const zone = await preferenceTimeZone(tx, existing.userId);
      const started = requestDate('started', dto, zone, storedDate(existing, 'started'));
      if (started === null) throw new BadRequestException(START_REQUIRED);
      const ended = requestDate('ended', dto, zone, storedDate(existing, 'ended'));

      // The rules apply to the entry as it would be after the edit.
      const after = {
        started: started ?? storedDate(existing, 'started'),
        ended: ended !== undefined ? ended : storedDate(existing, 'ended'),
        duration: dto.durationMinutes !== undefined ? dto.durationMinutes : existing.durationMinutes,
        quality: dto.quality !== undefined ? dto.quality : existing.quality,
      };
      if (!after.ended && after.duration === null && after.quality === null) throw new BadRequestException(CONTENT_REQUIRED);
      assertRecordDateOrder(after.started, after.ended, 'endedAt cannot be earlier than startedAt');
      assertDurationFits(after.started, after.ended, after.duration);

      const data: Prisma.SleepEntryUncheckedUpdateInput = {
        ...(started !== undefined ? recordDateColumns('started', started) : {}),
        ...(ended !== undefined ? recordDateColumns('ended', ended) : {}),
        ...(dto.durationMinutes !== undefined ? { durationMinutes: dto.durationMinutes } : {}),
        ...(dto.quality !== undefined ? { quality: dto.quality } : {}),
        ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
      };
      const dates = dateEditFields(dto, DATES);
      const userFields = [...Object.keys(data).filter((field) => !dates.columns.includes(field)), ...dates.sent];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.sleepEntry.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'sleep_entry_updated', { changedFields: [...userFields].sort() });
      return sleepEntryResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'SleepEntry', id);
      const existing = await tx.sleepEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'SleepEntry', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.sleepEntry.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'sleep_entry_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('SleepEntry'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
