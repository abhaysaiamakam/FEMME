import { Injectable, Logger } from '@nestjs/common';

import { PREGNANCY_NOT_ONGOING, isPregnancyTagged } from './notification-kinds.js';
import { ongoingPregnancy } from './pregnancy-guard.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma, type NotificationCategory, type NotificationChannel } from '../../generated/prisma/client.js';
import { EmailService } from '../email/email.service.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { notificationDefault } from '../health-profile/preferences.service.js';
import { DEFAULT_QUIET_HOURS, afterQuietHours } from './notification-schedule.js';
import { NotificationContentRegistry } from './notification-content.registry.js';
import { render } from './notification-templates.js';

/** Waits after a failed email; after the last one the delivery is failed. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000];
/** How long a claimed delivery is left alone before another worker may take it again. */
export const LEASE_MS = 10 * 60_000;
export const DISPATCH_BATCH = 100;
/** A pass keeps taking batches while there is work, up to this many; the rest goes to the next pass. */
const MAX_BATCHES = 50;

export type DispatchOutcome = 'SENT' | 'SUPPRESSED' | 'POSTPONED' | 'RETRY' | 'FAILED';

interface Claimed {
  id: string;
  userId: string;
  channel: NotificationChannel;
  attempts: number;
  category: NotificationCategory;
  type: string;
  templateVersion: number;
  createdAt: Date;
  subjectRef: string;
  dismissed: boolean;
}

/**
 * Sends what is due (M8.1 stage B; NOT-001/015, NOT-010, NOT-011, IDN-104). Each delivery is claimed before it is touched,
 * so parallel workers send it once, and every rule is checked again at the moment of sending. Email is at-least-once: a
 * crash between the mail server accepting a message and the record of it leads to one repeat after the lease.
 */
@Injectable()
export class NotificationDispatchService {
  private readonly logger = new Logger(NotificationDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly content: NotificationContentRegistry,
  ) {}

  async dispatch(now = new Date()): Promise<Partial<Record<DispatchOutcome, number>>> {
    const results: Partial<Record<DispatchOutcome, number>> = {};
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const claimed = await this.claim(now);
      await this.deliverAll(claimed, now, results);
      if (claimed.length < DISPATCH_BATCH) break;
    }
    return results;
  }

  private async deliverAll(claimed: Claimed[], now: Date, results: Partial<Record<DispatchOutcome, number>>): Promise<void> {
    for (const delivery of claimed) {
      let outcome: DispatchOutcome;
      try {
        outcome = await this.deliver(delivery, now);
      } catch (error) {
        // nothing about her or the message is logged
        this.logger.error({ msg: 'notification delivery step failed', deliveryId: delivery.id, error: error instanceof Error ? error.name : 'unknown' });
        outcome = 'RETRY';
      }
      results[outcome] = (results[outcome] ?? 0) + 1;
    }
  }

  private claim(now: Date): Promise<Claimed[]> {
    const lease = new Date(now.getTime() + LEASE_MS);
    return this.prisma.$queryRaw<Claimed[]>`
      WITH due AS (
        SELECT waiting."id" FROM "NotificationDelivery" waiting
        JOIN "Notification" about ON about."id" = waiting."notificationId"
        WHERE waiting."status" = 'SCHEDULED' AND waiting."nextAttemptAt" <= ${now}
        -- security notices never wait behind a pile of ordinary ones (all due when quiet hours end)
        ORDER BY (about."category" <> 'SECURITY'), waiting."nextAttemptAt", waiting."id"
        LIMIT ${DISPATCH_BATCH}
        FOR UPDATE OF waiting SKIP LOCKED
      )
      UPDATE "NotificationDelivery" delivery SET "nextAttemptAt" = ${lease}
      FROM due, "Notification" notification
      WHERE delivery."id" = due."id" AND notification."id" = delivery."notificationId"
      RETURNING delivery."id", delivery."userId", delivery."channel"::text AS "channel", delivery."attempts",
        notification."category"::text AS "category", notification."type", notification."templateVersion", notification."createdAt", notification."subjectRef",
        notification."dismissedAt" IS NOT NULL AS "dismissed"`;
  }

  private async deliver(delivery: Claimed, now: Date): Promise<DispatchOutcome> {
    const { userId, category, channel } = delivery;
    const security = category === 'SECURITY';
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, status: true, deletedAt: true, preferences: { select: { timeZone: true } }, notificationSettings: true },
    });
    // IDN-104: nothing to an account that is paused, suspended or being removed
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) return this.close(delivery, 'SUPPRESSED', 'ACCOUNT_INACTIVE');
    // M12.1: independent of the creation guard and the cancellation, at every attempt: a first one, a retry, a delayed one, one already leased
    if (isPregnancyTagged(delivery.type) && !(await this.pregnancyOngoing(userId))) return this.close(delivery, 'SUPPRESSED', PREGNANCY_NOT_ONGOING);
    const timeZone = user.preferences?.timeZone ?? DEFAULT_TIME_ZONE;
    const timed = this.content.get(delivery.type);
    // a medicine reminder sent late is worse than none (M8.2, D6)
    if (timed && now.getTime() - delivery.createdAt.getTime() > timed.expiresAfterMs) return this.close(delivery, 'SUPPRESSED', 'EXPIRED');

    if (!security) {
      // she has seen and put away the in-app notice: no email after that
      if (delivery.dismissed) return this.close(delivery, 'SUPPRESSED', 'DISMISSED');
      const [control, chosen] = await Promise.all([
        this.prisma.notificationCategoryControl.findUnique({ where: { userId_category: { userId, category } } }),
        this.prisma.notificationPreference.findUnique({ where: { userId_category_channel: { userId, category, channel } } }),
      ]);
      if (control?.paused) return this.close(delivery, 'SUPPRESSED', 'PAUSED');
      if (!(chosen?.enabled ?? notificationDefault(category, channel))) return this.close(delivery, 'SUPPRESSED', 'OPTED_OUT');
      // a snooze set or quiet hours changed since it was planned
      const settings = user.notificationSettings;
      const quiet = settings ? { enabled: settings.quietEnabled, start: settings.quietStart, end: settings.quietEnd } : DEFAULT_QUIET_HOURS;
      const from = control?.snoozedUntil && control.snoozedUntil > now ? control.snoozedUntil : now;
      const allowed = afterQuietHours(from, quiet, timeZone);
      if (timed) {
        // held, never postponed; the in-app notice is not subject to quiet hours (D4)
        if (channel === 'EMAIL' && from > now) return this.close(delivery, 'SUPPRESSED', 'SNOOZED');
        if (channel === 'EMAIL' && allowed > now && !(await timed.emailAllowedInQuietHours(userId))) return this.close(delivery, 'SUPPRESSED', 'QUIET_HOURS');
      } else if (allowed > now) {
        return this.postpone(delivery, allowed);
      }
    }

    if (channel === 'IN_APP' && isPregnancyTagged(delivery.type) && !(await this.pregnancyOngoing(userId))) return this.close(delivery, 'SUPPRESSED', PREGNANCY_NOT_ONGOING);
    if (channel === 'IN_APP') return this.sent(delivery, now);
    if (channel !== 'EMAIL') return this.close(delivery, 'SUPPRESSED', 'CHANNEL_UNAVAILABLE');
    const content = timed ? await timed.forEmail(delivery.subjectRef, userId) : null;
    if (timed && !content) return this.close(delivery, 'SUPPRESSED', 'NOT_NEEDED');
    const message = content
      ? render(content.type, content.version, content.when, content.timeZone, content.values)
      : render(delivery.type, delivery.templateVersion, delivery.createdAt, timeZone);
    if (!message) return this.close(delivery, 'FAILED', 'NO_TEMPLATE');
    // the last look before handing it over: after this a message cannot be recalled
    if (isPregnancyTagged(delivery.type) && !(await this.pregnancyOngoing(userId))) return this.close(delivery, 'SUPPRESSED', PREGNANCY_NOT_ONGOING);
    try {
      await this.email.sendNotificationEmail(user.email, message.title, message.lines);
    } catch {
      return this.failed(delivery, now);
    }
    return this.sent(delivery, now);
  }

  /** The dispatch guard's read (M12.1): the record, never her stage. A method of its own so that `deliver` passes no connection to a helper. */
  private pregnancyOngoing(userId: string): Promise<boolean> {
    return ongoingPregnancy(this.prisma, userId);
  }

  private async sent(delivery: Claimed, now: Date): Promise<DispatchOutcome> {
    await this.update(delivery, { status: 'SENT', sentAt: now, attempts: delivery.attempts + 1, nextAttemptAt: null, failureCode: null });
    return 'SENT';
  }

  private async close(delivery: Claimed, status: 'SUPPRESSED' | 'FAILED', failureCode: string): Promise<DispatchOutcome> {
    await this.update(delivery, { status, failureCode, nextAttemptAt: null });
    return status;
  }

  private async postpone(delivery: Claimed, until: Date): Promise<DispatchOutcome> {
    await this.update(delivery, { nextAttemptAt: until });
    return 'POSTPONED';
  }

  private async failed(delivery: Claimed, now: Date): Promise<DispatchOutcome> {
    const attempts = delivery.attempts + 1;
    const delay = RETRY_DELAYS_MS[attempts - 1];
    if (delay === undefined) {
      this.logger.warn({ msg: 'notification could not be delivered', deliveryId: delivery.id });
      await this.update(delivery, { status: 'FAILED', attempts, failureCode: 'DELIVERY_FAILED', nextAttemptAt: null });
      return 'FAILED';
    }
    await this.update(delivery, { attempts, failureCode: 'DELIVERY_FAILED', nextAttemptAt: new Date(now.getTime() + delay) });
    return 'RETRY';
  }

  /** Only while it is still waiting: something that suppressed it meanwhile wins. */
  private update(delivery: Claimed, data: Prisma.NotificationDeliveryUpdateManyMutationInput) {
    return this.prisma.notificationDelivery.updateMany({ where: { id: delivery.id, status: 'SCHEDULED' }, data });
  }
}
