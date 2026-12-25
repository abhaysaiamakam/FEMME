import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, CheckInKind, CheckInOccurrenceStatus, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CheckInsService as WellbeingCheckInsService } from '../wellbeing/check-ins.service.js';
import { CheckInSchedulesService } from './check-in-schedules.service.js';
import type { AnswerOccurrenceDto } from './dto/occurrence.dto.js';

/** How many times she can put one off (D7). */
export const MAX_LATER = 2;
const PAGE = 30;
/** What she is shown: the ones that reached her or were meant to, never the ones only planned or cancelled. */
const HISTORY: CheckInOccurrenceStatus[] = [CheckInOccurrenceStatus.SENT, CheckInOccurrenceStatus.DEFERRED, CheckInOccurrenceStatus.ANSWERED, CheckInOccurrenceStatus.SKIPPED, CheckInOccurrenceStatus.EXPIRED, CheckInOccurrenceStatus.SUPPRESSED];
const OPEN = new Set<CheckInOccurrenceStatus>([CheckInOccurrenceStatus.SENT, CheckInOccurrenceStatus.DEFERRED]);

const INCLUDE = { schedule: { select: { kind: true, trackingKind: true } } } as const;
type Row = Prisma.CheckInOccurrenceGetPayload<{ include: typeof INCLUDE }>;

export function occurrenceView(row: Row) {
  return {
    id: row.id,
    scheduleId: row.scheduleId,
    kind: row.schedule.kind,
    trackingKind: row.schedule.trackingKind,
    scheduledFor: row.scheduledFor,
    status: row.status,
    reason: row.reason,
    answeredAt: row.answeredAt,
    deferUntil: row.status === CheckInOccurrenceStatus.DEFERRED ? row.deferUntil : null,
    laterLeft: MAX_LATER - row.deferCount,
    canRespond: OPEN.has(row.status),
    // the record her answer made, if she answered a wellbeing check-in
    wellbeingCheckInId: row.wellbeingCheckInId,
  };
}

const closed = (message: string, error = 'CHECK_IN_CLOSED') => new ConflictException({ statusCode: 409, error, message });

/**
 * Her responses to a check-in (M8.3 stage C; PRO-010): answer, skip, put it off, or stop. Owner only. A response writes
 * only the occurrence, and, for the answer to a wellbeing check-in, one record through the wellbeing service in the same
 * transaction, so there is exactly one or none. It writes no schedule: stopping goes through the schedules service (D5).
 */
@Injectable()
export class CheckInResponsesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly wellbeing: WellbeingCheckInsService,
    private readonly schedules: CheckInSchedulesService,
  ) {}

  async history(ownerId: string, query: { limit?: number; cursor?: string }) {
    const limit = query.limit ?? PAGE;
    let before: { at: Date; id: string } | null = null;
    if (query.cursor) {
      const [at, id] = query.cursor.split('_') as [string, string];
      before = { at: new Date(Number(at)), id };
    }
    const rows = await this.prisma.checkInOccurrence.findMany({
      where: {
        userId: ownerId,
        status: { in: HISTORY },
        ...(before ? { OR: [{ scheduledFor: { lt: before.at } }, { scheduledFor: before.at, id: { lt: before.id } }] } : {}),
      },
      include: INCLUDE,
      orderBy: [{ scheduledFor: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return { data: page.map(occurrenceView), nextCursor: rows.length > limit && last ? `${last.scheduledFor.getTime()}_${last.id}` : null };
  }

  async get(ownerId: string, id: string) {
    const row = await this.prisma.checkInOccurrence.findFirst({ where: { id, userId: ownerId, status: { in: HISTORY } }, include: INCLUDE });
    if (!row) throw new NotFoundException('Check-in not found');
    return occurrenceView(row);
  }

  /** Her occurrence, locked, in the state it is in now. Another account's answers as a missing one. */
  private async lock(tx: Prisma.TransactionClient, ownerId: string, id: string): Promise<Row> {
    await tx.$queryRaw`SELECT "id" FROM "CheckInOccurrence" WHERE "id" = ${id} AND "userId" = ${ownerId} FOR UPDATE`;
    const row = await tx.checkInOccurrence.findFirst({ where: { id, userId: ownerId }, include: INCLUDE });
    if (!row || !HISTORY.includes(row.status)) throw new NotFoundException('Check-in not found');
    return row;
  }

  async answer(ownerId: string, id: string, dto: AnswerOccurrenceDto, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, ownerId, id);
      // a repeat of an answer is harmless: nothing is made twice
      if (row.status === CheckInOccurrenceStatus.ANSWERED) return occurrenceView(row);
      if (row.status === CheckInOccurrenceStatus.SKIPPED) throw closed('You have already skipped this check-in.', 'ALREADY_RESPONDED');
      if (!OPEN.has(row.status)) throw closed('This check-in can no longer be answered.');

      let recordId: string | null = null;
      if (row.schedule.kind === CheckInKind.WELLBEING) {
        if (!dto.kind) throw new BadRequestException('Say what you are rating: kind, and a rating or a stress level');
        // her own rating, through the one service that writes these records, in this transaction (provenance: quick log)
        const record = await this.wellbeing.create(ownerId, { kind: dto.kind, rating: dto.rating ?? null, stressLevel: dto.stressLevel ?? null, note: dto.note ?? null, occurredAt: now.toISOString() }, 'QUICK_LOG', undefined, tx);
        recordId = record.id;
      } else if (dto.kind || dto.rating !== undefined || dto.stressLevel || dto.note !== undefined) {
        throw new BadRequestException('This kind of check-in takes no answer to record: log it in the usual way and answer here to say it is done');
      }

      const updated = await tx.checkInOccurrence.update({
        where: { id },
        data: { status: CheckInOccurrenceStatus.ANSWERED, answeredAt: now, reason: null, wellbeingCheckInId: recordId },
        include: INCLUDE,
      });
      await this.audit.record(
        // the kind and whether a record was made; never what she rated
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_OCCURRENCE', resourceId: id, metadata: { operation: 'check_in_answered', kind: row.schedule.kind, recordMade: recordId !== null } },
        tx,
      );
      return occurrenceView(updated);
    });
  }

  async skip(ownerId: string, id: string, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, ownerId, id);
      if (row.status === CheckInOccurrenceStatus.SKIPPED) return occurrenceView(row);
      if (row.status === CheckInOccurrenceStatus.ANSWERED) throw closed('You have already answered this check-in.', 'ALREADY_RESPONDED');
      if (!OPEN.has(row.status)) throw closed('This check-in can no longer be skipped.');
      const updated = await tx.checkInOccurrence.update({ where: { id }, data: { status: CheckInOccurrenceStatus.SKIPPED, reason: null, answeredAt: now }, include: INCLUDE });
      await this.audit.record({ subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_OCCURRENCE', resourceId: id, metadata: { operation: 'check_in_skipped', kind: row.schedule.kind } }, tx);
      return occurrenceView(updated);
    });
  }

  async later(ownerId: string, id: string, hours: number, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, ownerId, id);
      if (row.status === CheckInOccurrenceStatus.ANSWERED || row.status === CheckInOccurrenceStatus.SKIPPED) throw closed('You have already responded to this check-in.', 'ALREADY_RESPONDED');
      if (!OPEN.has(row.status)) throw closed('This check-in can no longer be put off.');
      if (row.deferCount >= MAX_LATER) throw closed(`You can put a check-in off ${MAX_LATER} times.`, 'TOO_MANY_LATERS');
      const updated = await tx.checkInOccurrence.update({
        where: { id },
        data: { status: CheckInOccurrenceStatus.DEFERRED, deferUntil: new Date(now.getTime() + hours * 3_600_000), deferCount: { increment: 1 } },
        include: INCLUDE,
      });
      await this.audit.record({ subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_OCCURRENCE', resourceId: id, metadata: { operation: 'check_in_put_off', kind: row.schedule.kind, hours } }, tx);
      return occurrenceView(updated);
    });
  }

  /** She stops the check-in this came from: the schedule goes off (her request, through the schedules service). */
  async stop(ownerId: string, id: string, now = new Date()) {
    await this.schedules.stopFromOccurrence(ownerId, id, now);
    return this.get(ownerId, id);
  }
}
