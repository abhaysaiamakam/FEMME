import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { CheckInKind, CheckInOccurrenceStatus } from '../../generated/prisma/client.js';
import { checkInTimes } from './check-in-times.js';

/** How far ahead occurrences are planned. */
export const HORIZON_MS = 24 * 3_600_000;
const PASS_BATCH = 200;

/**
 * Turns her check-in schedules into the occurrences of the next day, and cancels those that no longer hold (M8.3).
 * It reads schedules and writes only occurrences (D5): nothing here creates, changes or deletes a schedule. Nothing is
 * sent from here.
 */
@Injectable()
export class CheckInPlannerService {
  private readonly logger = new Logger(CheckInPlannerService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Brings the coming occurrences of one schedule into line with what holds now. */
  async planSchedule(scheduleId: string, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // One planning per schedule at a time; the row it reads is held, so an edit made at the same moment is not
      // planned from its old form.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`check-ins:${scheduleId}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "CheckInSchedule" WHERE "id" = ${scheduleId} FOR SHARE`;
      const schedule = await tx.checkInSchedule.findUnique({ where: { id: scheduleId }, include: { user: { select: { status: true, deletedAt: true } } } });
      if (!schedule) return;

      const holds =
        schedule.enabled &&
        schedule.user.status === 'ACTIVE' &&
        !schedule.user.deletedAt &&
        // a condition check-in whose condition was deleted holds nothing
        (schedule.kind !== CheckInKind.CONDITION || schedule.conditionId !== null);

      const wanted = new Map<number, Date>();
      if (holds) {
        let times: Date[] = [];
        try {
          times = checkInTimes(schedule, now, new Date(now.getTime() + HORIZON_MS));
        } catch {
          this.logger.warn({ msg: 'check-in schedule could not be read', scheduleId });
        }
        for (const time of times) wanted.set(time.getTime(), time);
      }

      const existing = await tx.checkInOccurrence.findMany({ where: { scheduleId, scheduledFor: { gte: now } } });
      const cancel: string[] = [];
      for (const row of existing) {
        const key = row.scheduledFor.getTime();
        const target = wanted.get(key);
        wanted.delete(key);
        if (!target) {
          if (row.status === CheckInOccurrenceStatus.PLANNED) cancel.push(row.id);
        } else if (row.status === CheckInOccurrenceStatus.CANCELLED) {
          // Only what was cancelled comes back; one already acted on is never planned a second time.
          await tx.checkInOccurrence.update({ where: { id: row.id }, data: { status: CheckInOccurrenceStatus.PLANNED } });
        }
      }
      if (cancel.length) await tx.checkInOccurrence.updateMany({ where: { id: { in: cancel } }, data: { status: CheckInOccurrenceStatus.CANCELLED } });
      if (wanted.size) {
        await tx.checkInOccurrence.createMany({ data: [...wanted.values()].map((scheduledFor) => ({ scheduledFor, scheduleId, userId: schedule.userId })), skipDuplicates: true });
      }
    });
  }

  /** Every schedule that is on. One that fails is left for the next pass and stops nothing. */
  async planAll(now = new Date()): Promise<{ planned: number; failed: number }> {
    let cursor: string | undefined;
    let planned = 0;
    let failed = 0;
    for (;;) {
      const batch = await this.prisma.checkInSchedule.findMany({
        where: { enabled: true, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: PASS_BATCH,
        select: { id: true },
      });
      for (const schedule of batch) {
        try {
          await this.planSchedule(schedule.id, now);
          planned += 1;
        } catch (error) {
          failed += 1;
          this.logger.warn({ msg: 'check-in planning failed', scheduleId: schedule.id, error: error instanceof Error ? error.name : 'unknown' });
        }
      }
      if (batch.length < PASS_BATCH) return { planned, failed };
      cursor = batch[batch.length - 1].id;
    }
  }
}
