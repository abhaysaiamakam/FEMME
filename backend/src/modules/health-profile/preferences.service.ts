import { BadRequestException, ConflictException, HttpStatus, Injectable } from '@nestjs/common';

import {
  AuditAction,
  NotificationCategory,
  NotificationChannel,
  Prisma,
  type UserPreferences,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { normalizeTimeZone } from '../health-records/partial-date.js';
import { UpdateNotificationPreferencesDto, UpdatePreferencesDto } from './dto/update-preferences.dto.js';
import { DEFAULT_LANGUAGE, DEFAULT_TIME_ZONE, LANGUAGES, isSupportedLanguage } from './language-registry.js';

/**
 * Whether a channel of a category is on when she has not chosen. In-app and push are on except for product updates
 * (opt-in). Email is off until she selects it (NOT-001; owner decision 2026-12-08, M8.1). Security is always on.
 */
export function notificationDefault(category: NotificationCategory, channel: NotificationChannel): boolean {
  if (category === NotificationCategory.SECURITY) return true;
  return category !== NotificationCategory.PRODUCT_UPDATES && channel !== NotificationChannel.EMAIL;
}

const SETTINGS = [
  'timeZone',
  'language',
  'weightUnit',
  'heightUnit',
  'temperatureUnit',
  'glucoseUnit',
  'interactionMode',
  'explanationDetail',
] as const;

/**
 * Her preferences (M1.5 stage A, ADR-049). Owner-only (no share scope), not a
 * health record. Stored only: unit conversion is M2.3, display is P4, and
 * notifications are not delivered yet.
 */
@Injectable()
export class PreferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private view(stored: UserPreferences | null, notifications: Array<{ category: NotificationCategory; channel: NotificationChannel; enabled: boolean }>) {
    const preferences = stored ?? {
      timeZone: DEFAULT_TIME_ZONE,
      language: DEFAULT_LANGUAGE,
      weightUnit: null,
      heightUnit: null,
      temperatureUnit: null,
      glucoseUnit: null,
      interactionMode: null,
      explanationDetail: null,
      version: 0,
    };
    const chosen = new Map(notifications.map((row) => [`${row.category}:${row.channel}`, row.enabled]));

    return {
      timeZone: preferences.timeZone,
      // A stored zone the runtime no longer knows is reported, never replaced.
      timeZoneValid: normalizeTimeZone(preferences.timeZone) !== null,
      language: preferences.language,
      weightUnit: preferences.weightUnit,
      heightUnit: preferences.heightUnit,
      temperatureUnit: preferences.temperatureUnit,
      glucoseUnit: preferences.glucoseUnit,
      interactionMode: preferences.interactionMode,
      explanationDetail: preferences.explanationDetail,
      version: preferences.version,
      stored: stored !== null,
      notifications: Object.values(NotificationCategory).flatMap((category) =>
        Object.values(NotificationChannel).map((channel) => {
          const explicit = chosen.get(`${category}:${channel}`);
          return {
            category,
            channel,
            enabled: explicit ?? notificationDefault(category, channel),
            explicit: explicit !== undefined,
            locked: category === NotificationCategory.SECURITY,
          };
        }),
      ),
      supportedLanguages: Object.entries(LANGUAGES).map(([code, entry]) => ({ code, ...entry })),
    };
  }

  async getMine(userId: string) {
    const [stored, notifications] = await Promise.all([
      this.prisma.userPreferences.findUnique({ where: { userId } }),
      this.prisma.notificationPreference.findMany({ where: { userId } }),
    ]);
    return this.view(stored, notifications);
  }

  async updateMine(userId: string, dto: UpdatePreferencesDto) {
    const changed = SETTINGS.filter((key) => dto[key] !== undefined);
    if (changed.length === 0) {
      throw new BadRequestException('At least one setting must be supplied');
    }

    const data: Prisma.UserPreferencesUpdateInput = {};
    if (dto.timeZone !== undefined) {
      const zone = normalizeTimeZone(dto.timeZone);
      if (zone === null) throw new BadRequestException('timeZone must be a valid IANA time zone');
      data.timeZone = zone;
    }
    if (dto.language !== undefined) {
      if (!isSupportedLanguage(dto.language)) throw new BadRequestException('language is not supported');
      data.language = dto.language;
    }
    for (const key of ['weightUnit', 'heightUnit', 'temperatureUnit', 'glucoseUnit', 'interactionMode', 'explanationDetail'] as const) {
      if (dto[key] !== undefined) (data as Record<string, unknown>)[key] = dto[key];
    }

    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ version: number }>>`
        SELECT "version" FROM "UserPreferences" WHERE "userId" = ${userId} FOR UPDATE
      `;
      const currentVersion = locked[0]?.version ?? 0;

      if (dto.expectedVersion !== undefined && dto.expectedVersion !== currentVersion) {
        throw new ConflictException({
          statusCode: HttpStatus.CONFLICT,
          error: 'PREFERENCES_CONFLICT',
          message: 'Your preferences changed since you last loaded them. Reload and try again.',
        });
      }

      if (locked.length === 0) {
        await tx.userPreferences.create({
          data: {
            ...(data as Omit<Prisma.UserPreferencesUncheckedCreateInput, 'userId' | 'timeZone' | 'language'>),
            userId,
            timeZone: (data.timeZone as string | undefined) ?? DEFAULT_TIME_ZONE,
            language: (data.language as string | undefined) ?? DEFAULT_LANGUAGE,
          },
        });
      } else {
        await tx.userPreferences.update({ where: { userId }, data: { ...data, version: { increment: 1 } } });
      }

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: locked.length === 0 ? AuditAction.CREATE : AuditAction.UPDATE,
          resourceType: 'USER_PREFERENCES',
          resourceId: userId,
          metadata: { operation: 'preferences_updated', changedFields: [...changed].sort() },
        },
        tx,
      );

      const [stored, notifications] = await Promise.all([
        tx.userPreferences.findUnique({ where: { userId } }),
        tx.notificationPreference.findMany({ where: { userId } }),
      ]);
      return this.view(stored, notifications);
    });
  }

  async updateNotifications(userId: string, dto: UpdateNotificationPreferencesDto) {
    const keys = dto.settings.map((setting) => `${setting.category}:${setting.channel}`);
    if (keys.length === 0 || new Set(keys).size !== keys.length) {
      throw new BadRequestException('settings must be a non-empty list without duplicates');
    }
    if (dto.settings.some((setting) => setting.category === NotificationCategory.SECURITY && !setting.enabled)) {
      throw new BadRequestException('Security notifications cannot be turned off');
    }

    return this.prisma.$transaction(async (tx) => {
      for (const setting of dto.settings) {
        await tx.notificationPreference.upsert({
          where: { userId_category_channel: { userId, category: setting.category, channel: setting.channel } },
          create: { userId, category: setting.category, channel: setting.channel, enabled: setting.enabled },
          update: { enabled: setting.enabled },
        });
      }

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'NOTIFICATION_PREFERENCES',
          resourceId: userId,
          metadata: { operation: 'notification_preferences_updated', changedSettings: [...keys].sort() },
        },
        tx,
      );

      const [stored, notifications] = await Promise.all([
        tx.userPreferences.findUnique({ where: { userId } }),
        tx.notificationPreference.findMany({ where: { userId } }),
      ]);
      return this.view(stored, notifications);
    });
  }
}
