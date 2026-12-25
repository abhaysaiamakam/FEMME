import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client.js';
import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ActivityEntriesService } from '../wellbeing/activity-entries.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { BASELINE_DAYS, compareWithUsual, RECENT_DAYS, type BaselineResult } from './behaviour-baseline.js';
import { isSignalKey, SIGNAL_KEYS, SIGNALS, type Platform, type SignalKey } from './behaviour-signals.js';
import type { AddSignalDaysDto, AddStepsDto, SetSignalsDto } from './behaviour.dto.js';

const LIMITS = 'This is how your phone was used, not a health measurement. It cannot say how you feel or why anything changed.';

/** `recordId`: the latest day the comparison rests on, so anything said from it can be traced. */
export type SignalChange = BaselineResult & { signal: SignalKey; title: string; asks: boolean; recordId?: string };

/**
 * Her phone signals (M17.1) and what differs from her own usual (M17.2). Nothing is taken without both her behaviour consent and that
 * signal switched on. Kept apart from every health record (BEH-048).
 */
@Injectable()
export class BehaviourService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
    private readonly audits: AuditService,
    private readonly activities: ActivityEntriesService,
  ) {}

  async consented(userId: string): Promise<boolean> {
    const purpose = CONSENT_PURPOSES.BEHAVIOURAL_SIGNALS;
    return (await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized;
  }

  private async requireConsent(userId: string): Promise<void> {
    if (!(await this.consented(userId))) throw new ForbiddenException('Turn on behaviour and routine signals first.');
  }

  private async today(userId: string, now = new Date()): Promise<string> {
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
    return todayIn(now, preferences?.timeZone ?? DEFAULT_TIME_ZONE);
  }

  async settings(userId: string) {
    const row = await this.prisma.behaviourSetting.findUnique({ where: { userId } });
    const platform = (row?.platform ?? null) as Platform | null;
    return {
      consented: await this.consented(userId),
      platform,
      addStepsAutomatically: row?.addStepsAutomatically ?? false,
      signals: SIGNAL_KEYS.map((key) => ({
        key, title: SIGNALS[key].title, keeps: SIGNALS[key].keeps, platforms: SIGNALS[key].platforms,
        enabled: row?.signals.includes(key) ?? false,
      })),
    };
  }

  async set(userId: string, dto: SetSignalsDto) {
    if (dto.enabled.length) await this.requireConsent(userId);
    const missing = dto.enabled.filter((key) => !SIGNALS[key].platforms.includes(dto.platform));
    if (missing.length) throw new BadRequestException(`This platform does not give: ${missing.join(', ')}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.behaviourSetting.upsert({ where: { userId }, create: { userId, platform: dto.platform, signals: dto.enabled, addStepsAutomatically: dto.addStepsAutomatically ?? false }, update: { platform: dto.platform, signals: dto.enabled, addStepsAutomatically: dto.addStepsAutomatically } });
      await this.audits.record({ actorId: userId, subjectId: userId, action: 'UPDATE', resourceType: 'BEHAVIOUR_SETTING', resourceId: userId, metadata: { operation: 'behaviour_signals_set' } }, tx);
    });
    return this.settings(userId);
  }

  async add(userId: string, dto: AddSignalDaysDto) {
    await this.requireConsent(userId);
    const setting = await this.prisma.behaviourSetting.findUnique({ where: { userId } });
    const today = await this.today(userId);
    for (const item of dto.days) {
      if (!setting?.signals.includes(item.signal)) throw new ForbiddenException(`${item.signal} is not switched on.`);
      if (item.value > SIGNALS[item.signal].max) throw new BadRequestException(`${item.signal} cannot be more than ${SIGNALS[item.signal].max} in a day`);
      if ((item.signal === 'APP_CATEGORY_MINUTES') !== (item.category !== undefined)) throw new BadRequestException('A kind of app is given with time by kind of app, and only then');
      if (item.day > today) throw new BadRequestException('A day that has not come cannot be recorded');
    }
    await this.prisma.$transaction(async (tx) => {
      for (const item of dto.days) {
        const key = { userId, day: parseCalendarDate(item.day, 'day')!, signal: item.signal, category: item.category ?? '' };
        await tx.behaviourDay.upsert({ where: { userId_day_signal_category: key }, create: { ...key, value: item.value, platform: setting!.platform }, update: { value: item.value } });
      }
    });
    // "always add": only days that are over, so a count is never added half way through
    if (setting?.addStepsAutomatically) {
      for (const item of dto.days) {
        if (item.signal === 'STEPS' && item.value > 0 && item.day < today) await this.addToActivity(userId, item.day);
      }
    }
    return { kept: dto.days.length };
  }

  /** What to ask her: the latest counted day, today or yesterday, that is not in her activity log yet. */
  async stepsToAdd(userId: string) {
    const setting = await this.prisma.behaviourSetting.findUnique({ where: { userId } });
    const addAutomatically = setting?.addStepsAutomatically ?? false;
    if (!setting?.signals.includes('STEPS') || !(await this.consented(userId))) return { suggestion: null, addAutomatically };
    const yesterday = new Date(Date.parse(`${await this.today(userId)}T00:00:00.000Z`) - 86_400_000);
    const row = await this.prisma.behaviourDay.findFirst({ where: { userId, signal: 'STEPS', day: { gte: yesterday }, value: { gt: 0 }, activityEntryId: null }, orderBy: { day: 'desc' } });
    return { suggestion: row ? { day: serializeCalendarDate(row.day)!, steps: row.value } : null, addAutomatically };
  }

  /** Her yes: that day's steps become an activity entry. A second yes for the same day changes that entry, never adds another. */
  async addSteps(userId: string, dto: AddStepsDto) {
    await this.requireConsent(userId);
    const setting = await this.prisma.behaviourSetting.findUnique({ where: { userId } });
    if (!setting?.signals.includes('STEPS')) throw new ForbiddenException('STEPS is not switched on.');
    const entry = await this.addToActivity(userId, dto.day, dto.steps, true);
    if (dto.always) await this.prisma.behaviourSetting.update({ where: { userId }, data: { addStepsAutomatically: true } });
    return entry;
  }

  private async linkDay(tx: Prisma.TransactionClient, row: { id: string; activityEntryId: string | null }, entryId: string): Promise<void> {
    const linked = await tx.behaviourDay.updateMany({ where: { id: row.id, activityEntryId: row.activityEntryId }, data: { activityEntryId: entryId } });
    if (linked.count === 0) throw new ConflictException('These steps were just added. Reload and look again.');
  }

  private async addToActivity(userId: string, day: string, hers?: number, asked = false) {
    const date = parseCalendarDate(day, 'day')!;
    const row = await this.prisma.behaviourDay.findFirst({ where: { userId, signal: 'STEPS', day: date } });
    if (!row) throw new BadRequestException('No steps were counted for that day');
    const steps = hers ?? row.value;
    // already added (also when her phone data was cleared and sent again)
    const existing = await this.prisma.activityEntry.findFirst({
      where: { userId, OR: [...(row.activityEntryId ? [{ id: row.activityEntryId }] : []), { startedOn: date, steps: { not: null }, source: 'DEVICE_IMPORTED' }] },
    });
    if (existing) {
      if (row.activityEntryId !== existing.id) await this.linkDay(this.prisma, row, existing.id);
      if (!asked || existing.steps === steps) return this.activities.get(userId, existing.id);
      return this.activities.update(userId, existing.id, { steps, expectedRevision: existing.revision });
    }
    // she deleted it: only her own new yes brings it back
    if (row.activityEntryId && !asked) return null;
    // the entry and the link to its day commit together, so two syncs at once cannot add the same day twice
    return this.activities.create(userId, { name: 'Walking', steps, startedOn: { precision: 'DAY', value: day } } as never, hers !== undefined && hers !== row.value ? 'FORM' : 'CONNECTED_DATA', undefined, (tx, entryId) => this.linkDay(tx, row, entryId));
  }

  async days(userId: string, signal?: string) {
    if (signal !== undefined && !isSignalKey(signal)) throw new BadRequestException('Unknown signal');
    const rows = await this.prisma.behaviourDay.findMany({ where: { userId, ...(signal ? { signal } : {}) }, orderBy: [{ day: 'desc' }, { signal: 'asc' }, { category: 'asc' }], take: 1000 });
    return { data: rows.map((row) => ({ day: serializeCalendarDate(row.day)!, signal: row.signal, category: row.category || null, value: row.value })) };
  }

  /** Everything kept, gone. Her switches stay as they are. */
  async clear(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.behaviourDay.deleteMany({ where: { userId } });
      await this.audits.record({ actorId: userId, subjectId: userId, action: 'DELETE', resourceType: 'BEHAVIOUR_SETTING', resourceId: userId, metadata: { operation: 'behaviour_days_cleared' } }, tx);
      return { deleted: count };
    });
  }

  /** Each switched-on signal against her own usual. Nothing without consent; a signal she switched off is not looked at. */
  async changes(userId: string, now = new Date()): Promise<{ changes: SignalChange[]; limitation: string }> {
    if (!(await this.consented(userId))) return { changes: [], limitation: LIMITS };
    const setting = await this.prisma.behaviourSetting.findUnique({ where: { userId } });
    const signals = (setting?.signals ?? []).filter(isSignalKey).filter((key) => key !== 'APP_CATEGORY_MINUTES');
    const today = await this.today(userId, now);
    const from = new Date(Date.parse(`${today}T00:00:00.000Z`) - (BASELINE_DAYS + RECENT_DAYS) * 86_400_000);
    const rows = await this.prisma.behaviourDay.findMany({ where: { userId, signal: { in: signals }, day: { gte: from } }, orderBy: { day: 'desc' }, select: { id: true, day: true, signal: true, value: true } });
    return {
      changes: signals.map((signal) => {
        const mine = rows.filter((row) => row.signal === signal);
        const values = mine.map((row) => ({ day: serializeCalendarDate(row.day)!, value: row.value }));
        return { signal, title: SIGNALS[signal].title, asks: SIGNALS[signal].asks, recordId: mine[0]?.id, ...compareWithUsual(values, today, SIGNALS[signal].floor) };
      }),
      limitation: LIMITS,
    };
  }
}
