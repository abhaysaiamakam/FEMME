import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { dateEditFields, preferenceTimeZone, recordDateColumnNames, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateJournalEntryDto, UpdateJournalEntryDto } from './dto/journal-entry.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { assertDayOrTime, authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

const DATES = ['occurred'] as const;
const TIME_REQUIRED = 'A day or time is required: send occurredAt, or occurredOn with precision DAY';

export function journalEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'JournalEntry', DATES));
}

@Injectable()
export class JournalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Hers alone: there is no share for the journal, and every other account is refused. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'JournalEntry', actorId, ownerId);
      const page = await logPageIds(tx, 'JournalEntry', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.journalEntry.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(journalEntryResponse), nextCursor: page.nextCursor };
    });
  }

  /**
   * Only the dates of her entries between two days (M12.2, D8): for her pregnancy view, owner only, never her words. The words are not
   * selected; the date of each entry is read through the one mapper for partial dates. An exact time becomes the day it was where she is.
   */
  async datesBetween(userId: string, from: string, to: string, zone: string): Promise<Array<{ id: string; date: string; precision: string | null }>> {
    const day = (value: string, shift: number) => new Date(Date.parse(`${value}T00:00:00Z`) + shift * 86_400_000);
    const names = recordDateColumnNames('occurred');
    const select = {
      id: true, source: true, verification: true, inputChannel: true, revision: true, lastCorrectedAt: true,
      [names.at]: true, [names.on]: true, [names.precision]: true, [names.timeZone]: true, [names.timeZoneSource]: true,
    } as unknown as Prisma.JournalEntrySelect;
    // a day or two either side is read, then trimmed to the days asked for
    const wide = { gte: day(from, -1), lte: day(to, 2) };
    const rows = (await this.prisma.journalEntry.findMany({
      where: { userId, OR: [{ occurredOn: wide }, { occurredOn: null, occurredAt: wide }] },
      select,
      orderBy: [{ occurredOn: 'asc' }, { occurredAt: 'asc' }, { id: 'asc' }],
      take: 2000,
    })) as unknown as Array<Parameters<typeof journalEntryResponse>[0]>;
    return rows
      .map((row) => {
        // the mapper puts the date of the entry, with its precision, under the name of its day column
        const entry = journalEntryResponse(row) as unknown as { id: string; occurredOn: { value: string | null; precision: string; timeZone?: string } | null };
        const when = entry.occurredOn;
        const date = !when?.value ? null : when.precision === 'DATETIME' ? new Intl.DateTimeFormat('en-CA', { timeZone: when.timeZone ?? zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(when.value)) : when.value.slice(0, 10);
        return { id: entry.id, date, precision: when?.precision ?? null };
      })
      .filter((entry): entry is { id: string; date: string; precision: string | null } => entry.date !== null && entry.date >= from && entry.date <= to);
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Journal entry not found');
      await authorizeLogEntry(this.accessControl, tx, 'JournalEntry', actorId, entry, 'READ');
      return journalEntryResponse(entry);
    });
  }

  async create(userId: string, dto: CreateJournalEntryDto, channel: LogChannel, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, userId));
      if (!occurred) throw new BadRequestException(TIME_REQUIRED);
      assertDayOrTime(occurred);

      const provenance = logProvenance(channel);
      const entry = await tx.journalEntry.create({
        data: {
          userId,
          // Her words exactly as written.
          content: dto.content,
          ...recordDateColumns('occurred', occurred),
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'JournalEntry', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'journal_entry_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await recordIdempotency(tx, claim, entry.id);
      return journalEntryResponse(entry);
    });
  }

  async update(actorId: string, id: string, dto: UpdateJournalEntryDto) {
    const changes = ['content', 'occurredAt', 'occurredOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'JournalEntry', id);
      const existing = await tx.journalEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'JournalEntry', actorId, existing, 'UPDATE');

      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, existing.userId), storedDate(existing, 'occurred'));
      if (occurred === null) throw new BadRequestException(TIME_REQUIRED);
      if (occurred !== undefined) assertDayOrTime(occurred);
      const dates = dateEditFields(dto, DATES);
      const data: Prisma.JournalEntryUncheckedUpdateInput = {
        ...(dto.content !== undefined ? { content: dto.content } : {}),
        ...(occurred !== undefined ? recordDateColumns('occurred', occurred) : {}),
      };
      const userFields = [...Object.keys(data).filter((field) => !dates.columns.includes(field)), ...dates.sent];
      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.journalEntry.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'journal_entry_updated', { changedFields: [...userFields].sort() });
      return journalEntryResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'JournalEntry', id);
      const existing = await tx.journalEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'JournalEntry', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.journalEntry.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'journal_entry_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('JournalEntry'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
