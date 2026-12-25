import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { CheckInFrequency, CheckInKind, CheckInOccurrenceStatus, NotificationCategory, type Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { checkInTimes } from './check-in-times.js';

export const CHECK_IN_TYPE = 'checkin.due';
export const TRACKING_TYPE = 'checkin.tracking';
const TEMPLATE_VERSION = 1;
/** D6: past this from its time, an occurrence is not sent: 24 hours for daily, 72 hours for weekly. */
export const EXPIRY_MS: Record<CheckInFrequency, number> = { DAILY: 24 * 3_600_000, WEEKLY: 72 * 3_600_000 };
const BATCH = 100;
const MAX_BATCHES = 50;

const SUBJECT = {
  id: true,
  userId: true,
  status: true,
  scheduledFor: true,
  deferUntil: true,
  deferCount: true,
  schedule: true,
  user: { select: { status: true, deletedAt: true } },
} as const;
type Subject = Prisma.CheckInOccurrenceGetPayload<{ select: typeof SUBJECT }>;

type Closed = 'SENT' | 'CANCELLED' | 'EXPIRED' | 'SUPPRESSED';

/**
 * Hands due check-in occurrences to notifications (M8.3 stage B; PRO-002, PRO-010, NOT-010). They are ordinary
 * notifications, so quiet hours, her daily limit and her pause and snooze apply: what they hold back is moved to later,
 * never dropped (D6), unless that would make it later than it may be, when it expires and is recorded as expired.
 * Everything is checked again at the moment of sending. It writes only occurrences and notifications, never a schedule (D5).
 */
@Injectable()
export class CheckInSenderService {
  private readonly logger = new Logger(CheckInSenderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async sendDue(now = new Date()): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    const seen = new Set<string>();
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const due = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "CheckInOccurrence"
        WHERE ("status" = 'PLANNED' AND "scheduledFor" <= ${now}) OR ("status"::text = 'DEFERRED' AND "deferUntil" <= ${now})
        ORDER BY COALESCE("deferUntil", "scheduledFor"), "id" LIMIT ${BATCH + seen.size}`;
      const fresh = due.filter((row) => !seen.has(row.id));
      if (!fresh.length) break;
      for (const { id } of fresh) {
        seen.add(id);
        try {
          const outcome = await this.sendOne(id, now);
          results[outcome] = (results[outcome] ?? 0) + 1;
        } catch (error) {
          // nothing about her or the check-in is logged
          this.logger.warn({ msg: 'check-in could not be sent', occurrenceId: id, error: error instanceof Error ? error.name : 'unknown' });
          results.FAILED = (results.FAILED ?? 0) + 1;
        }
      }
    }
    return results;
  }

  private async sendOne(id: string, now: Date): Promise<string> {
    const occurrence = await this.prisma.checkInOccurrence.findFirst({ where: { id, status: { in: [CheckInOccurrenceStatus.PLANNED, CheckInOccurrenceStatus.DEFERRED] } }, select: SUBJECT });
    if (!occurrence) return 'GONE';
    const expiry = EXPIRY_MS[occurrence.schedule.frequency];
    // one she put off is late from the time she asked for, not from its own time (M8.3 stage C)
    const since = occurrence.status === CheckInOccurrenceStatus.DEFERRED && occurrence.deferUntil ? occurrence.deferUntil : occurrence.scheduledFor;
    if (since > now) return 'WAITING';
    const late = now.getTime() - since.getTime();
    if (late > expiry) return this.close(occurrence, 'EXPIRED', 'TOO_LATE');
    if (!this.stillWanted(occurrence)) return this.close(occurrence, 'CANCELLED', 'NO_LONGER_WANTED');

    // The key names this occurrence, so that two workers make one notification. How long it may still be held back is
    // what is left of its time, so that it is never later in all than D6 allows.
    const outcome = await this.notifications.plan(
      {
        userId: occurrence.userId,
        type: occurrence.schedule.kind === CheckInKind.TRACKING ? TRACKING_TYPE : CHECK_IN_TYPE,
        category: NotificationCategory.REMINDERS,
        templateVersion: TEMPLATE_VERSION,
        subjectRef: occurrence.id,
        // each time she puts it off is a new notice
        window: occurrence.deferCount ? String(occurrence.deferCount) : '',
        maxDelayMs: expiry - late,
      },
      now,
    );
    if (outcome.planned || outcome.reason === 'DUPLICATE') return this.close(occurrence, 'SENT', null);
    if (outcome.reason === 'ACCOUNT_INACTIVE') return this.close(occurrence, 'CANCELLED', outcome.reason);
    if (outcome.reason === 'TOO_LATE') return this.close(occurrence, 'EXPIRED', outcome.reason);
    return this.close(occurrence, 'SUPPRESSED', outcome.reason);
  }

  /** Whether the schedule, her account and this very time still hold. */
  private stillWanted({ schedule, user, scheduledFor }: Subject): boolean {
    if (user.status !== 'ACTIVE' || user.deletedAt || !schedule.enabled) return false;
    // a condition check-in whose condition was deleted holds nothing
    if (schedule.kind === CheckInKind.CONDITION && schedule.conditionId === null) return false;
    return checkInTimes(schedule, scheduledFor, new Date(scheduledFor.getTime() + 1)).length > 0;
  }

  private async close(occurrence: Subject, status: Closed, reason: string | null): Promise<string> {
    // only as it was read: a response she made meanwhile (answer, skip, putting it off again) wins
    await this.prisma.checkInOccurrence.updateMany({ where: { id: occurrence.id, status: occurrence.status, deferCount: occurrence.deferCount }, data: { status, reason } });
    return status;
  }
}
