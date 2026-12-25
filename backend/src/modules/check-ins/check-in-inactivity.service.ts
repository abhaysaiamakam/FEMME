import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { NotificationCategory, Prisma } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';

export const INACTIVITY_TYPE = 'checkin.inactivity';
const TEMPLATE_VERSION = 1;
const DAY_MS = 24 * 3_600_000;
/** D9: this long with no record and no answered check-in. */
export const QUIET_FOR_MS = 14 * DAY_MS;
/** D9: at most one message in this long. */
export const AT_MOST_EVERY_MS = 30 * DAY_MS;
const EXPIRY_MS = 3 * DAY_MS;
const BATCH = 200;

/**
 * The gentle message after a long time without records (M8.3 stage D; PRO-005, D9). Only for someone with a check-in
 * switched on, only if she has not switched these messages off, and at most once in 30 days. Reduced use is never read as
 * anything about her health: the message asks only whether to keep, change or pause her reminders, and its wording has no
 * health term. To decide, it reads only the time of her latest record of the kinds below, never what a record says, and
 * keeps nothing but the date of the last message.
 *
 * Not read, by earlier owner decisions that limit who reads them: daily bleeding (M7.4, no analysis until a later
 * decision) and the M10.1 logs, sleep, activity, food, drinks, wellbeing and the journal (G4). An answered check-in still
 * counts as use, whatever its kind. Whether to count those kinds too is put to the owner (M8.3 stage D).
 */
@Injectable()
export class CheckInInactivityService {
  private readonly logger = new Logger(CheckInInactivityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The time of her latest sign of use: any tracked record, an answered check-in, or a change to an active check-in. */
  async lastActive(userId: string): Promise<Date | null> {
    const rows = await this.prisma.$queryRaw<Array<{ at: Date | null }>>(Prisma.sql`
      SELECT GREATEST(
        (SELECT max("createdAt") FROM "SymptomEntry" WHERE "userId" = ${userId}),
        (SELECT max("createdAt") FROM "CycleRecord" WHERE "userId" = ${userId}),
        (SELECT max("createdAt") FROM "ReproductiveObservation" WHERE "userId" = ${userId}),
        (SELECT max("createdAt") FROM "Measurement" WHERE "userId" = ${userId}),
        (SELECT max("recordedAt") FROM "MedicationDoseLog" WHERE "userId" = ${userId}),
        (SELECT max("answeredAt") FROM "CheckInOccurrence" WHERE "userId" = ${userId} AND "status"::text = 'ANSWERED'),
        (SELECT max("updatedAt") FROM "CheckInSchedule" WHERE "userId" = ${userId} AND "enabled")
      ) AS "at"`);
    return rows[0]?.at ?? null;
  }

  async nudgeAll(now = new Date()): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    let cursor: string | undefined;
    for (;;) {
      const people = await this.prisma.checkInSchedule.findMany({
        where: { enabled: true, ...(cursor ? { userId: { gt: cursor } } : {}) },
        distinct: ['userId'],
        orderBy: { userId: 'asc' },
        take: BATCH,
        select: { userId: true },
      });
      for (const { userId } of people) {
        try {
          const outcome = await this.nudge(userId, now);
          results[outcome] = (results[outcome] ?? 0) + 1;
        } catch (error) {
          this.logger.warn({ msg: 'inactivity message could not be planned', error: error instanceof Error ? error.name : 'unknown' });
          results.FAILED = (results.FAILED ?? 0) + 1;
        }
      }
      if (people.length < BATCH) return results;
      cursor = people[people.length - 1].userId;
    }
  }

  async nudge(userId: string, now = new Date()): Promise<string> {
    const preference = await this.prisma.checkInPreference.findUnique({ where: { userId }, select: { inactivityPrompts: true, lastInactivityPromptAt: true } });
    if (preference && !preference.inactivityPrompts) return 'OFF';
    if (preference?.lastInactivityPromptAt && now.getTime() - preference.lastInactivityPromptAt.getTime() < AT_MOST_EVERY_MS) return 'RECENT';
    if (!(await this.prisma.checkInSchedule.count({ where: { userId, enabled: true } }))) return 'NO_CHECK_IN';
    const last = await this.lastActive(userId);
    if (!last || now.getTime() - last.getTime() < QUIET_FOR_MS) return 'ACTIVE';

    const outcome = await this.notifications.plan(
      // one a day at most, however often this runs
      { userId, type: INACTIVITY_TYPE, category: NotificationCategory.REMINDERS, templateVersion: TEMPLATE_VERSION, subjectRef: userId, window: now.toISOString().slice(0, 10), maxDelayMs: EXPIRY_MS },
      now,
    );
    if (outcome.planned || outcome.reason === 'DUPLICATE') {
      await this.prisma.checkInPreference.upsert({ where: { userId }, create: { userId, lastInactivityPromptAt: now }, update: { lastInactivityPromptAt: now } });
      return 'SENT';
    }
    return outcome.reason;
  }
}
