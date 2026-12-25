import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { MedicationReminderStatus, MedicationStatus, NotificationCategory, type Prisma } from '../../generated/prisma/client.js';
import { NotificationContentRegistry, type ResolvedContent } from '../notifications/notification-content.registry.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { occurrences } from './occurrences.js';
import { withinMedication } from './within-medication.js';

export const REMINDER_TYPE = 'reminder.medication';
const DETAIL_TYPE = 'reminder.medication.detail';
const TEMPLATE_VERSION = 1;
/** D6: later than this past its time, a reminder is not sent. */
export const EXPIRY_MS = 60 * 60_000;
const BATCH = 100;
const MAX_BATCHES = 50;
const NAME_LENGTH = 100;

const SUBJECT = {
  id: true,
  userId: true,
  scheduledFor: true,
  remindAt: true,
  snoozedUntil: true,
  snoozeCount: true,
  updatedAt: true,
  scheduleId: true,
  schedule: true,
  medication: { include: { reminderSetting: true } },
  user: { select: { status: true, deletedAt: true, reminderPreference: true } },
} as const;
type Subject = Prisma.MedicationReminderGetPayload<{ select: typeof SUBJECT }>;

type Decision = { status: 'CANCELLED' | 'EXPIRED' | 'SUPPRESSED'; reason: string } | 'WAIT' | 'SEND';

/**
 * From when lateness is counted (D6). A reminder planned after its lead time had already begun, say a long lead and a
 * dose only minutes away, is not late: it counts from when it was planned, and never from later than the dose time.
 */
export function lateSince(reminder: { snoozedUntil: Date | null; remindAt: Date; scheduledFor: Date; updatedAt: Date }): Date {
  if (reminder.snoozedUntil) return reminder.snoozedUntil;
  const planned = Math.min(reminder.updatedAt.getTime(), reminder.scheduledFor.getTime());
  return new Date(Math.max(reminder.remindAt.getTime(), planned));
}

/**
 * Hands due reminders to notifications (M8.2 stage B; MED-030 to MED-032). Everything is checked again at the moment of
 * sending. It writes only reminders and notifications, never a medication or a schedule (MED-035).
 */
@Injectable()
export class ReminderSenderService implements OnModuleInit {
  private readonly logger = new Logger(ReminderSenderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly content: NotificationContentRegistry,
  ) {}

  onModuleInit(): void {
    this.content.register(REMINDER_TYPE, {
      expiresAfterMs: EXPIRY_MS,
      emailAllowedInQuietHours: async (userId) => (await this.prisma.medicationReminderPreference.findUnique({ where: { userId } }))?.emailInQuietHours ?? false,
      forEmail: (id, userId) => this.contentFor(id, userId, 'EMAIL'),
      inApp: (id, userId) => this.contentFor(id, userId, 'IN_APP'),
    });
  }

  async sendDue(now = new Date()): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    const seen = new Set<string>();
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const due = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "MedicationReminder"
        WHERE "status" = 'PLANNED' AND COALESCE("snoozedUntil", "remindAt") <= ${now}
        ORDER BY COALESCE("snoozedUntil", "remindAt"), "id" LIMIT ${BATCH + seen.size}`;
      const fresh = due.filter((row) => !seen.has(row.id));
      if (!fresh.length) break;
      for (const { id } of fresh) {
        seen.add(id);
        try {
          const outcome = await this.sendOne(id, now);
          results[outcome] = (results[outcome] ?? 0) + 1;
        } catch (error) {
          // nothing about her or the medicine is logged
          this.logger.warn({ msg: 'reminder could not be sent', reminderId: id, error: error instanceof Error ? error.name : 'unknown' });
          results.FAILED = (results.FAILED ?? 0) + 1;
        }
      }
    }
    return results;
  }

  private async sendOne(id: string, now: Date): Promise<string> {
    const reminder = await this.prisma.medicationReminder.findFirst({ where: { id, status: MedicationReminderStatus.PLANNED }, select: SUBJECT });
    if (!reminder) return 'GONE';
    const decision = await this.decide(reminder, now);
    if (decision === 'WAIT') return 'WAITING';
    if (decision !== 'SEND') return this.close(reminder, decision.status, decision.reason);

    // The key names this reminder and this snooze, so that two workers make one notification.
    const outcome = await this.notifications.deliverNow(
      { userId: reminder.userId, type: REMINDER_TYPE, subjectRef: reminder.id, window: String(reminder.snoozeCount), templateVersion: TEMPLATE_VERSION },
      now,
    );
    if (outcome.planned || outcome.reason === 'DUPLICATE') return this.close(reminder, 'SENT', null);
    if (outcome.reason === 'ACCOUNT_INACTIVE') return this.close(reminder, 'CANCELLED', outcome.reason);
    return this.close(reminder, 'SUPPRESSED', outcome.reason);
  }

  private async decide(reminder: Subject, now: Date): Promise<Decision> {
    if (now.getTime() - lateSince(reminder).getTime() > EXPIRY_MS) return { status: 'EXPIRED', reason: 'TOO_LATE' };
    if (!(await this.stillWanted(reminder))) return { status: 'CANCELLED', reason: 'NO_LONGER_WANTED' };
    if (reminder.user.reminderPreference?.pausedAll || reminder.medication.reminderSetting?.paused) return { status: 'SUPPRESSED', reason: 'PAUSED' };
    const control = await this.prisma.notificationCategoryControl.findUnique({ where: { userId_category: { userId: reminder.userId, category: NotificationCategory.REMINDERS } } });
    if (control?.paused) return { status: 'SUPPRESSED', reason: 'PAUSED' };
    // her snooze of all reminders: wait for it, and expire if it lasts too long
    if (control?.snoozedUntil && control.snoozedUntil > now) return 'WAIT';
    return 'SEND';
  }

  /** Whether the medicine, its schedule, her choice and this very time still hold, and she has not answered it. */
  private async stillWanted(reminder: Subject): Promise<boolean> {
    const { medication, schedule, user } = reminder;
    if (user.status !== 'ACTIVE' || user.deletedAt) return false;
    if (!medication.reminderSetting?.enabled || medication.status !== MedicationStatus.ACTIVE || !schedule.isActive) return false;
    if (!occurrences(schedule, reminder.scheduledFor, new Date(reminder.scheduledFor.getTime() + 1)).length) return false;
    if (!withinMedication(reminder.scheduledFor, medication)) return false;
    return !(await this.prisma.medicationDoseLog.count({ where: { scheduleId: reminder.scheduleId, scheduledFor: reminder.scheduledFor } }));
  }

  private async close(reminder: Subject, status: 'SENT' | 'CANCELLED' | 'EXPIRED' | 'SUPPRESSED', reason: string | null): Promise<string> {
    // only as it was read: a snooze or a cancellation made meanwhile wins
    await this.prisma.medicationReminder.updateMany({
      where: { id: reminder.id, status: MedicationReminderStatus.PLANNED, snoozeCount: reminder.snoozeCount },
      data: { status, reason },
    });
    return status;
  }

  /**
   * What a notification about a reminder says. In email the name appears only if she opted in (D9), and nothing at all
   * once the reminder is no longer wanted. In the app she is signed in and always sees it.
   */
  private async contentFor(id: string, ownerId: string, channel: 'EMAIL' | 'IN_APP'): Promise<ResolvedContent | null> {
    const reminder = await this.prisma.medicationReminder.findFirst({ where: { id, userId: ownerId }, select: SUBJECT });
    if (!reminder) return null;
    if (channel === 'EMAIL' && !(await this.stillWanted(reminder))) return null;
    const detailed = channel === 'IN_APP' || Boolean(reminder.user.reminderPreference?.detailedEmail);
    const name = reminder.medication.name.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().slice(0, NAME_LENGTH);
    return {
      type: detailed ? DETAIL_TYPE : REMINDER_TYPE,
      version: TEMPLATE_VERSION,
      when: reminder.scheduledFor,
      timeZone: reminder.schedule.timezone,
      ...(detailed ? { values: { name } } : {}),
    };
  }
}
