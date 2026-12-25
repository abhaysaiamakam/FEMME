import { ConflictException, HttpStatus, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, NotificationCategory, NotificationChannel, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { notificationDefault } from '../health-profile/preferences.service.js';
import { DEFAULT_DAILY_LIMIT, DEFAULT_QUIET_HOURS, dueAt, afterQuietHours } from './notification-schedule.js';
import { NotificationContentRegistry } from './notification-content.registry.js';
import { PREGNANCY_NOT_ONGOING, isPregnancyTagged, isProactive } from './notification-kinds.js';
import { ongoingPregnancyLocked } from './pregnancy-guard.js';
import { render } from './notification-templates.js';
import type { CategoryControlDto, UpdateNotificationSettingsDto } from './notifications.dto.js';

/** What a producer asks for. Wording comes from the template of `type` and `templateVersion`, never from the caller. */
export interface NotificationRequest {
  userId: string;
  type: string;
  category: NotificationCategory;
  templateVersion: number;
  /** The id of what it is about: never text. */
  subjectRef: string;
  /** Distinguishes repeats about the same subject, for example a date. Without it one subject is notified once. */
  window?: string;
  /**
   * The longest it may be held back by quiet hours, her limit or her snooze (M8.3). If it would be due later than this
   * from now, nothing is made: it is not sent late. Without it a notification is held for as long as the rules say.
   */
  maxDelayMs?: number;
}

export type PlanOutcome = { planned: true; id: string; dueAt: Date } | { planned: false; reason: 'ACCOUNT_INACTIVE' | 'PAUSED' | 'NO_CHANNEL' | 'DUPLICATE' | 'TOO_LATE' | 'PREGNANCY_NOT_ONGOING' };

/** The channels that exist today. A stored push preference is kept and unused until the mobile app (M15.1). */
const CHANNELS = [NotificationChannel.IN_APP, NotificationChannel.EMAIL];
const PAGE = 20;

/**
 * Types whose email is limited within a rolling 24 hours; every one is still shown in the app. A person holding her
 * password could otherwise fill her mailbox with new signatures (R-47; owner decision 2026-12-08, amending D8).
 */
export const EMAIL_CAPS_PER_DAY: Record<string, number> = { 'security.new-device': 3 };
const DAY_MS = 24 * 60 * 60_000;

const settingsView = (row: { quietEnabled: boolean; quietStart: string; quietEnd: string; dailyLimit: number; version: number } | null) => ({
  quietHours: row ? { enabled: row.quietEnabled, start: row.quietStart, end: row.quietEnd } : DEFAULT_QUIET_HOURS,
  dailyLimit: row?.dailyLimit ?? DEFAULT_DAILY_LIMIT,
  version: row?.version ?? 0,
});

const include = { deliveries: { select: { channel: true, status: true, sentAt: true }, orderBy: { channel: 'asc' as const } } };
const view = (row: Prisma.NotificationGetPayload<{ include: typeof include }>, timeZone: string) => ({
  // the in-app text comes from the same versioned template as the email; null for a type without one
  message: render(row.type, row.templateVersion, row.createdAt, timeZone),
  id: row.id,
  category: row.category,
  type: row.type,
  templateVersion: row.templateVersion,
  subjectRef: row.subjectRef,
  createdAt: row.createdAt,
  dueAt: row.dueAt,
  dismissedAt: row.dismissedAt,
  deliveries: row.deliveries,
});

/**
 * Notifications (M8.1 stage A; NOT-002, NOT-010 to NOT-012, PRO-020): planning, her settings and her history. Nothing is
 * sent here: sending is stage B. Owner-only: no share and no staff route reaches any of it.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly content: NotificationContentRegistry,
  ) {}

  /**
   * A time-critical notification, due now (M8.2, D3, D4): not counted in the daily limit and never moved. In quiet hours
   * the email is recorded as held and will not be sent; the in-app notice appears.
   */
  async deliverNow(request: { userId: string; type: string; subjectRef: string; window: string; templateVersion: number }, now = new Date()): Promise<PlanOutcome> {
    // the gate (M8.3, IDN-093): a message FEMME starts never bypasses her controls
    if (isProactive(request.type)) throw new Error('A proactive notification goes through planning, never the time-critical path');
    const { userId } = request;
    const category = NotificationCategory.REMINDERS;
    const quietAllowed = (await this.content.get(request.type)?.emailAllowedInQuietHours(userId)) ?? false;
    const dedupeKey = `${request.type}:${request.subjectRef}:${request.window}`;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`notify:${userId}`}))`;
      const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true, deletedAt: true, preferences: { select: { timeZone: true } }, notificationSettings: true } });
      if (!user || user.status !== 'ACTIVE' || user.deletedAt) return { planned: false, reason: 'ACCOUNT_INACTIVE' };
      // M12.1: a pregnancy notification needs an ongoing pregnancy record, whatever her stage; nothing is written, so the duplicate key stays free
      if (isPregnancyTagged(request.type) && !(await ongoingPregnancyLocked(tx, userId))) return { planned: false, reason: PREGNANCY_NOT_ONGOING };
      if (await tx.notification.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } }, select: { id: true } })) return { planned: false, reason: 'DUPLICATE' };
      const control = await tx.notificationCategoryControl.findUnique({ where: { userId_category: { userId, category } } });
      if (control?.paused) return { planned: false, reason: 'PAUSED' };
      const chosen = await tx.notificationPreference.findMany({ where: { userId, category } });
      const channels = CHANNELS.filter((channel) => chosen.find((row) => row.channel === channel)?.enabled ?? notificationDefault(category, channel));
      if (!channels.length) return { planned: false, reason: 'NO_CHANNEL' };
      const timeZone = user.preferences?.timeZone ?? DEFAULT_TIME_ZONE;
      const quiet = !quietAllowed && afterQuietHours(now, settingsView(user.notificationSettings).quietHours, timeZone) > now;
      const row = await tx.notification.create({
        data: { userId, category, type: request.type, subjectRef: request.subjectRef, dedupeKey, templateVersion: request.templateVersion, dueAt: now, createdAt: now },
      });
      await tx.notificationDelivery.createMany({
        data: channels.map((channel) =>
          quiet && channel === NotificationChannel.EMAIL
            ? { notificationId: row.id, userId, channel, status: 'SUPPRESSED' as const, failureCode: 'QUIET_HOURS', nextAttemptAt: null }
            : { notificationId: row.id, userId, channel, nextAttemptAt: now },
        ),
      });
      return { planned: true, id: row.id, dueAt: now };
    });
  }

  /** In the app the owner sees the detail, looked up now; the stored notification holds none. */
  private async shown(row: Prisma.NotificationGetPayload<{ include: typeof include }>, timeZone: string) {
    const content = await this.content.get(row.type)?.inApp(row.subjectRef, row.userId);
    const base = view(row, timeZone);
    return content ? { ...base, message: render(content.type, content.version, content.when, content.timeZone, content.values) } : base;
  }

  /**
   * Records a notification and the time it is due. Security notices are due at once on both channels and ignore every
   * control. One planning per person at a time, so that the daily limit and the duplicate rule hold under load.
   */
  async plan(request: NotificationRequest, now = new Date()): Promise<PlanOutcome> {
    const { userId, category } = request;
    // the gate (M8.3, IDN-093): a message FEMME starts is never a security notice, which no control can mute
    if (isProactive(request.type) && category === NotificationCategory.SECURITY) throw new Error('A proactive notification cannot be a security notice');
    const security = category === NotificationCategory.SECURITY;
    const dedupeKey = `${request.type}:${request.subjectRef}:${request.window ?? ''}`;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`notify:${userId}`}))`;
      const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true, deletedAt: true, preferences: { select: { timeZone: true } }, notificationSettings: true } });
      // IDN-104, D10: nothing for a paused or removed account, and so nothing to send later
      if (!user || user.status !== 'ACTIVE' || user.deletedAt) return { planned: false, reason: 'ACCOUNT_INACTIVE' };
      // M12.1: as above
      if (isPregnancyTagged(request.type) && !(await ongoingPregnancyLocked(tx, userId))) return { planned: false, reason: PREGNANCY_NOT_ONGOING };
      if (await tx.notification.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } }, select: { id: true } })) return { planned: false, reason: 'DUPLICATE' };

      const control = security ? null : await tx.notificationCategoryControl.findUnique({ where: { userId_category: { userId, category } } });
      if (control?.paused) return { planned: false, reason: 'PAUSED' };
      const chosen = security ? [] : await tx.notificationPreference.findMany({ where: { userId, category } });
      let channels = CHANNELS.filter((channel) => security || (chosen.find((row) => row.channel === channel)?.enabled ?? notificationDefault(category, channel)));
      const cap = security ? EMAIL_CAPS_PER_DAY[request.type] : undefined;
      if (cap !== undefined) {
        // counted under the same per-person lock, so that sign-ins at the same moment cannot pass it together
        const emailed = await tx.notificationDelivery.count({ where: { userId, channel: NotificationChannel.EMAIL, notification: { type: request.type, category: NotificationCategory.SECURITY, createdAt: { gt: new Date(now.getTime() - DAY_MS) } } } });
        if (emailed >= cap) channels = channels.filter((channel) => channel !== NotificationChannel.EMAIL);
      }
      if (!channels.length) return { planned: false, reason: 'NO_CHANNEL' };

      const settings = settingsView(user.notificationSettings);
      const due = security
        ? now
        : await dueAt({
            now,
            timeZone: user.preferences?.timeZone ?? DEFAULT_TIME_ZONE,
            quiet: settings.quietHours,
            snoozedUntil: control?.snoozedUntil ?? null,
            dailyLimit: settings.dailyLimit,
            // time-critical types do not use up her limit (M8.2, D3)
            countBetween: (from, to) => tx.notification.count({ where: { userId, category: { not: NotificationCategory.SECURITY }, type: { notIn: this.content.timedTypes() }, dueAt: { gte: from, lt: to } } }),
          });
      if (request.maxDelayMs !== undefined && due.getTime() - now.getTime() > request.maxDelayMs) return { planned: false, reason: 'TOO_LATE' };
      const row = await tx.notification.create({
        data: { userId, category, type: request.type, subjectRef: request.subjectRef, dedupeKey, templateVersion: request.templateVersion, dueAt: due, createdAt: now },
      });
      await tx.notificationDelivery.createMany({ data: channels.map((channel) => ({ notificationId: row.id, userId, channel, nextAttemptAt: due })) });
      return { planned: true, id: row.id, dueAt: due };
    });
  }

  /**
   * Closes what is still waiting to be sent for one notification (M14.4 D26): used when what it pointed to was taken back. A message already
   * accepted by an outside provider cannot be recalled. Owner-bound: another woman's notification is untouched.
   */
  async closeWaiting(userId: string, notificationId: string, code: string): Promise<number> {
    const result = await this.prisma.notificationDelivery.updateMany({ where: { notificationId, userId, status: 'SCHEDULED' }, data: { status: 'SUPPRESSED', failureCode: code.slice(0, 64), nextAttemptAt: null } });
    return result.count;
  }

  /** Her history, newest first (NOT-012). */
  async list(userId: string, query: { limit?: number; cursor?: string }) {
    const limit = query.limit ?? PAGE;
    if (query.cursor && !(await this.prisma.notification.count({ where: { id: query.cursor, userId } }))) throw new BadRequestException('Unknown cursor');
    const rows = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      include,
    });
    const page = rows.slice(0, limit);
    const timeZone = await this.timeZone(userId);
    return { data: await Promise.all(page.map((row) => this.shown(row, timeZone))), nextCursor: rows.length > limit ? page[page.length - 1].id : null };
  }

  /** What happened to the notifications of one type about these subjects of hers: channels and outcomes, no content (MED-034). */
  async deliveriesFor(userId: string, type: string, subjectRefs: string[]) {
    const rows = await this.prisma.notification.findMany({
      where: { userId, type, subjectRef: { in: subjectRefs } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { subjectRef: true, deliveries: { select: { channel: true, status: true, failureCode: true, sentAt: true }, orderBy: { channel: 'asc' } } },
    });
    const found = new Map<string, Array<(typeof rows)[number]['deliveries'][number]>>();
    for (const row of rows) found.set(row.subjectRef, [...(found.get(row.subjectRef) ?? []), ...row.deliveries]);
    return found;
  }

  /** In-app notices that are due and not dismissed. */
  async unreadCount(userId: string, now = new Date()) {
    return { count: await this.prisma.notification.count({ where: { userId, dismissedAt: null, dueAt: { lte: now }, deliveries: { some: { channel: 'IN_APP', status: { not: 'SUPPRESSED' } } } } }) };
  }

  async dismiss(userId: string, id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId, dismissedAt: null }, data: { dismissedAt: new Date() } });
    const row = await this.prisma.notification.findFirst({ where: { id, userId }, include });
    if (!row) throw new NotFoundException('Notification not found');
    return this.shown(row, await this.timeZone(userId));
  }

  async settings(userId: string) {
    const [row, controls] = await Promise.all([
      this.prisma.notificationSettings.findUnique({ where: { userId } }),
      this.prisma.notificationCategoryControl.findMany({ where: { userId } }),
    ]);
    return {
      ...settingsView(row),
      categories: Object.values(NotificationCategory).map((category) => {
        const control = controls.find((value) => value.category === category);
        return { category, locked: category === NotificationCategory.SECURITY, paused: control?.paused ?? false, snoozedUntil: control?.snoozedUntil ?? null };
      }),
    };
  }

  async updateSettings(userId: string, dto: UpdateNotificationSettingsDto) {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.notificationSettings.findUnique({ where: { userId } });
      if (dto.expectedVersion !== undefined && dto.expectedVersion !== (current?.version ?? 0)) throw stale();
      // only what was sent: a field left out arrives as undefined and must not overwrite what is stored
      const sent = Object.fromEntries(Object.entries(dto.quietHours ?? {}).filter(([, value]) => value !== undefined && value !== null));
      const next = { ...settingsView(current).quietHours, ...sent };
      if (next.start === next.end) throw new BadRequestException('Quiet hours cannot start and end at the same time; switch them off instead');
      const data = { quietEnabled: next.enabled, quietStart: next.start, quietEnd: next.end, dailyLimit: dto.dailyLimit ?? current?.dailyLimit ?? DEFAULT_DAILY_LIMIT };
      await tx.notificationSettings.upsert({ where: { userId }, create: { userId, ...data }, update: { ...data, version: { increment: 1 } } });
      await this.record(tx, userId, 'notification_settings_updated');
    });
    return this.settings(userId);
  }

  async controlCategory(userId: string, category: NotificationCategory, dto: CategoryControlDto) {
    // PRO-020: security notices can be neither paused nor snoozed
    if (category === NotificationCategory.SECURITY) throw new BadRequestException('Security notifications cannot be paused or snoozed');
    if (dto.paused == null && dto.snoozedUntil === undefined) throw new BadRequestException('Send paused or snoozedUntil');
    const data = {
      ...(dto.paused != null ? { paused: dto.paused } : {}),
      ...(dto.snoozedUntil !== undefined ? { snoozedUntil: dto.snoozedUntil === null ? null : new Date(dto.snoozedUntil) } : {}),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.notificationCategoryControl.upsert({ where: { userId_category: { userId, category } }, create: { userId, category, ...data }, update: data });
      await this.record(tx, userId, 'notification_category_updated');
    });
    return this.settings(userId);
  }

  private async timeZone(userId: string): Promise<string> {
    return (await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }))?.timeZone ?? DEFAULT_TIME_ZONE;
  }

  private record(tx: Prisma.TransactionClient, userId: string, operation: string) {
    return this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'NOTIFICATION_PREFERENCES', resourceId: userId, metadata: { operation } }, tx);
  }
}

const stale = () => new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'NOTIFICATION_SETTINGS_STALE', message: 'These settings changed since you loaded them. Reload and try again.' });
