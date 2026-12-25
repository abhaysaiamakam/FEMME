import { ConflictException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, NotificationCategory, type LoggingReminder } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CrossConditionDataLayer } from '../cross-condition/cross-condition-data-layer.service.js';
import { reminderDays, type Needed } from '../cross-condition/relationship/analysis-needed.js';
import { RelationshipCatalog } from '../cross-condition/relationship/relationship-catalog.service.js';
import { exclusionFor } from '../cross-condition/trust-filter.js';
import { FindingsApiService } from '../findings/findings-api.service.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../findings/findings.constants.js';
import { NotificationsService } from '../notifications/notifications.service.js';

/** The generic reminder she already knows (M8.3): nothing on a lock screen says what it is about. */
export const REMINDER_TYPE = 'checkin.tracking';
const TEMPLATE_VERSION = 1;
const DAY_MS = 86_400_000;
const PAGE = 200;

export type ReminderOutcome = 'SENT' | 'NOT_TODAY' | 'WAITING' | 'NOT_PERMITTED' | 'ENDED' | 'HELD';

/** Her day and time, in her preferred zone, else UTC. */
function localNow(now: Date, zone: string | null): { day: string; time: string } {
  const at = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = at(zone ?? 'UTC');
  } catch {
    parts = at('UTC');
  }
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** What the current finding of a relationship still needs, if anything that days can meet. */
function neededIn(result: unknown): Needed[] {
  const analyses = (result as { analyses?: Array<{ needed?: Needed }> } | null)?.analyses ?? [];
  return analyses.flatMap((analysis) => analysis.needed ?? []);
}

/**
 * A reminder she turns on herself to log on the days a relationship finding still needs (M11.5, G8). It goes through
 * ordinary notification planning, so quiet hours, her daily limit, her pause and her channel choices apply. It ends
 * itself when nothing more is needed, or the finding or the relationship is gone. A day she does not answer is nothing:
 * it is not recorded as a day without anything.
 */
@Injectable()
export class LoggingRemindersService {
  private readonly logger = new Logger(LoggingRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly findings: FindingsApiService,
    private readonly layer: CrossConditionDataLayer,
    private readonly catalog: RelationshipCatalog,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Turns it on for the relationship of one of her findings, or changes its time. Safe to repeat. */
  async turnOn(userId: string, findingId: string, timeOfDay: string) {
    // hers, readable, and not of a retired relationship
    const finding = await this.findings.get(userId, findingId);
    const days = finding.analysisKey === RELATIONSHIP_ANALYSIS_KEY && !finding.permissionWithdrawn ? reminderDays(neededIn(finding.result)) : [];
    if (!days.length) throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'NOTHING_TO_REMIND', message: 'This finding does not need you to log on particular days.' });
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.loggingReminder.upsert({
        where: { userId_relationshipKey: { userId, relationshipKey: finding.subjectKey } },
        create: { userId, relationshipKey: finding.subjectKey, timeOfDay },
        update: { timeOfDay },
      });
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'LOGGING_REMINDER', resourceId: saved.id, metadata: { operation: 'logging_reminder_on' } }, tx);
      return saved;
    });
    return { id: row.id, timeOfDay: row.timeOfDay, cycleDays: days };
  }

  async list(userId: string) {
    const rows = await this.prisma.loggingReminder.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, take: 100 });
    return rows.map((row) => ({ id: row.id, timeOfDay: row.timeOfDay }));
  }

  async turnOff(userId: string, id: string) {
    const removed = await this.prisma.$transaction(async (tx) => {
      const count = (await tx.loggingReminder.deleteMany({ where: { id, userId } })).count;
      if (count) await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'LOGGING_REMINDER', resourceId: id, metadata: { operation: 'logging_reminder_off' } }, tx);
      return count;
    });
    if (!removed) throw new NotFoundException('Reminder not found');
    return { id, removed: true };
  }

  async sendDue(now = new Date()): Promise<Partial<Record<ReminderOutcome | 'FAILED', number>>> {
    const results: Partial<Record<ReminderOutcome | 'FAILED', number>> = {};
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.prisma.loggingReminder.findMany({ where: cursor ? { id: { gt: cursor } } : {}, orderBy: { id: 'asc' }, take: PAGE });
      for (const row of batch) {
        try {
          const outcome = await this.sendOne(row, now);
          results[outcome] = (results[outcome] ?? 0) + 1;
        } catch (error) {
          this.logger.warn({ msg: 'logging reminder could not be sent', error: error instanceof Error ? error.name : 'unknown' });
          results.FAILED = (results.FAILED ?? 0) + 1;
        }
      }
      if (batch.length < PAGE) return results;
      cursor = batch[batch.length - 1].id;
    }
  }

  /** It has nothing left to do: removed, so that nothing is sent for it again. */
  private async end(row: LoggingReminder): Promise<ReminderOutcome> {
    await this.prisma.loggingReminder.deleteMany({ where: { id: row.id } });
    return 'ENDED';
  }

  /** Everything is checked again at the moment of sending; nothing was decided ahead. */
  private async sendOne(row: LoggingReminder, now: Date): Promise<ReminderOutcome> {
    const user = await this.prisma.user.findUnique({ where: { id: row.userId }, select: { status: true, deletedAt: true, preferences: { select: { timeZone: true } } } });
    if (!user || user.status !== 'ACTIVE' || user.deletedAt) return 'NOT_PERMITTED';
    const { day, time } = localNow(now, user.preferences?.timeZone ?? null);
    if (time < row.timeOfDay) return 'WAITING';

    const finding = await this.prisma.finding.findFirst({
      where: { userId: row.userId, analysisKey: RELATIONSHIP_ANALYSIS_KEY, subjectKey: row.relationshipKey, status: { in: ['CURRENT', 'STALE'] } },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      select: { result: true },
    });
    const days = finding ? reminderDays(neededIn(finding.result)) : [];
    if (!days.length) return this.end(row);

    const period = await this.prisma.cycleRecord.findFirst({
      where: { userId: row.userId, duplicateOfId: null, periodStart: { lte: new Date(`${day}T00:00:00.000Z`) } },
      orderBy: { periodStart: 'desc' },
      select: { periodStart: true, source: true, verification: true },
    });
    if (!period || exclusionFor('CycleRecord', period as never, new Set())) return 'NOT_TODAY';
    const cycleDay = Math.round((Date.parse(`${day}T00:00:00.000Z`) - period.periodStart.getTime()) / DAY_MS) + 1;
    if (!days.includes(cycleDay)) return 'NOT_TODAY';

    const access = await this.layer.permitted(row.userId);
    if (!access) return 'NOT_PERMITTED';
    const eligible = (await this.catalog.eligible(access.reports, day)).find((item) => item.relationship.key === row.relationshipKey);
    if (!eligible) return this.end(row);
    if (eligible.status !== 'RUNNABLE') return 'NOT_PERMITTED';

    const [hour, minute] = time.split(':').map(Number);
    const outcome = await this.notifications.plan(
      { userId: row.userId, type: REMINDER_TYPE, category: NotificationCategory.REMINDERS, templateVersion: TEMPLATE_VERSION, subjectRef: row.id, window: day, maxDelayMs: (24 * 60 - hour * 60 - minute) * 60_000 },
      now,
    );
    return outcome.planned ? 'SENT' : 'HELD';
  }
}
