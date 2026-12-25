import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { TERM_CODING_COLUMNS, codeTerm } from '../vocabularies/term-coding.js';
import type { CreateActivityEntryDto, UpdateActivityEntryDto } from './dto/activity-entry.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

const DATES = ['started'] as const;
const START_REQUIRED = 'A start is required: send startedAt, or startedOn with precision UNKNOWN if she does not know it';

export function activityEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'ActivityEntry', DATES));
}

@Injectable()
export class ActivityEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Her own entries, or, with an explicit LIFESTYLE share for clinical care, another woman's. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'ActivityEntry', actorId, ownerId);
      const page = await logPageIds(tx, 'ActivityEntry', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.activityEntry.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(activityEntryResponse), nextCursor: page.nextCursor };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.activityEntry.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Activity entry not found');
      await authorizeLogEntry(this.accessControl, tx, 'ActivityEntry', actorId, entry, 'READ');
      return activityEntryResponse(entry);
    });
  }

  /** `alongside`: a write of the caller's that must commit with the entry or not at all. */
  async create(userId: string, dto: CreateActivityEntryDto, channel: LogChannel, claim?: IdempotencyClaim, alongside?: (tx: Prisma.TransactionClient, entryId: string) => Promise<void>) {
    return this.prisma.$transaction(async (tx) => {
      const zone = await preferenceTimeZone(tx, userId);
      const started = requestDate('started', dto, zone);
      if (!started) throw new BadRequestException(START_REQUIRED);

      const provenance = logProvenance(channel);
      const entry = await tx.activityEntry.create({
        data: {
          userId,
          name: dto.name,
          // The vocabulary reading of the name; the name stays as she wrote it.
          ...codeTerm('activity-kind', dto.name, dto.termCode),
          ...recordDateColumns('started', started),
          durationMinutes: dto.durationMinutes ?? null,
          steps: dto.steps ?? null,
          effort: dto.effort ?? null,
          note: dto.note?.trim() || null,
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'ActivityEntry', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'activity_entry_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await alongside?.(tx, entry.id);
      await recordIdempotency(tx, claim, entry.id);
      return activityEntryResponse(entry);
    });
  }

  async update(actorId: string, id: string, dto: UpdateActivityEntryDto) {
    const changes = ['name', 'termCode', 'durationMinutes', 'steps', 'effort', 'note', 'startedAt', 'startedOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'ActivityEntry', id);
      const existing = await tx.activityEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'ActivityEntry', actorId, existing, 'UPDATE');

      const zone = await preferenceTimeZone(tx, existing.userId);
      const started = requestDate('started', dto, zone, storedDate(existing, 'started'));
      if (started === null) throw new BadRequestException(START_REQUIRED);

      const data: Prisma.ActivityEntryUncheckedUpdateInput = {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        // Re-read only when the text or the chosen term changes.
        ...((dto.name !== undefined && dto.name !== existing.name) || dto.termCode !== undefined
          ? codeTerm('activity-kind', dto.name ?? existing.name, dto.termCode)
          : {}),
        ...(started !== undefined ? recordDateColumns('started', started) : {}),
        ...(dto.durationMinutes !== undefined ? { durationMinutes: dto.durationMinutes } : {}),
        ...(dto.steps !== undefined ? { steps: dto.steps } : {}),
        ...(dto.effort !== undefined ? { effort: dto.effort } : {}),
        ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
      };
      // The coding columns are derived: she edited `termCode` only when she sent it.
      const dates = dateEditFields(dto, DATES);
      const userFields = [
        ...Object.keys(data).filter((field) => !TERM_CODING_COLUMNS.includes(field) && !dates.columns.includes(field)),
        ...dates.sent,
        ...(dto.termCode !== undefined ? ['termCode'] : []),
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.activityEntry.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'activity_entry_updated', { changedFields: [...userFields].sort() });
      return activityEntryResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'ActivityEntry', id);
      const existing = await tx.activityEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'ActivityEntry', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.activityEntry.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'activity_entry_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('ActivityEntry'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
