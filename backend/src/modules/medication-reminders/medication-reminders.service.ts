import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, MedicationReminderStatus, RecordSource } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { MedicationDosesService } from '../medications/medication-doses.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AnswerReminderDto, ReminderPreferencesDto, SetMedicationReminderDto } from './dto/set-medication-reminder.dto.js';
import { ReminderPlannerService } from './reminder-planner.service.js';
import { REMINDER_TYPE } from './reminder-sender.service.js';

const SHOWN = 50;
/** A reminder can be snoozed only this long after its time. */
const SNOOZE_LIMIT_MS = 12 * 3_600_000;
/** As the dose log allows for a device clock running ahead. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;
const ANSWER_ATTEMPTS = 3;

/**
 * Her reminder choice for one of her own medications (M8.2). Off until she turns it on; owner only; it changes no
 * medication and no schedule (MED-035).
 */
@Injectable()
export class MedicationRemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly planner: ReminderPlannerService,
    private readonly doses: MedicationDosesService,
    private readonly notifications: NotificationsService,
  ) {}

  async view(ownerId: string, medicationId: string, now = new Date()) {
    await this.own(ownerId, medicationId);
    const [setting, upcoming] = await Promise.all([
      this.prisma.medicationReminderSetting.findUnique({ where: { medicationId } }),
      this.prisma.medicationReminder.findMany({
        where: { medicationId, userId: ownerId, status: MedicationReminderStatus.PLANNED, scheduledFor: { gte: now } },
        orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }],
        take: SHOWN,
        select: { id: true, scheduleId: true, scheduledFor: true, remindAt: true },
      }),
    ]);
    return {
      medicationId,
      enabled: setting?.enabled ?? false,
      leadMinutes: setting?.leadMinutes ?? 0,
      paused: setting?.paused ?? false,
      recordMissed: setting?.recordMissed ?? false,
      missedAfterHours: setting?.missedAfterHours ?? 4,
      // D12: without push these cannot be relied on to alert her; any screen must say so.
      dependableAlarm: false,
      upcoming,
    };
  }

  async set(ownerId: string, medicationId: string, dto: SetMedicationReminderDto) {
    await this.own(ownerId, medicationId);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.medicationReminderSetting.findUnique({ where: { medicationId } });
      const paused = dto.paused ?? before?.paused ?? false;
      const recordMissed = dto.recordMissed ?? before?.recordMissed ?? false;
      const missedAfterHours = dto.missedAfterHours ?? before?.missedAfterHours ?? 4;
      const data = { enabled: dto.enabled, leadMinutes: dto.leadMinutes, paused, recordMissed, missedAfterHours };
      if (before && (Object.keys(data) as Array<keyof typeof data>).every((key) => before[key] === data[key])) return;
      // switched on now: nothing earlier is ever recorded
      const recordMissedSince = recordMissed ? (before?.recordMissed ? before.recordMissedSince : new Date()) : null;
      await tx.medicationReminderSetting.upsert({ where: { medicationId }, create: { medicationId, userId: ownerId, ...data, recordMissedSince }, update: { ...data, recordMissedSince } });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'MEDICATION_REMINDER', resourceId: medicationId, metadata: { operation: 'medication_reminder_set', ...data } },
        tx,
      );
    });
    // At once rather than at the next pass, so what she sees matches what she chose.
    await this.planner.planMedication(medicationId);
    return this.view(ownerId, medicationId);
  }

  async preferences(ownerId: string) {
    const row = await this.prisma.medicationReminderPreference.findUnique({ where: { userId: ownerId } });
    return {
      pausedAll: row?.pausedAll ?? false,
      detailedEmail: row?.detailedEmail ?? false,
      emailInQuietHours: row?.emailInQuietHours ?? false,
    };
  }

  async setPreferences(ownerId: string, dto: ReminderPreferencesDto) {
    const data = { pausedAll: dto.pausedAll, detailedEmail: dto.detailedEmail, emailInQuietHours: dto.emailInQuietHours };
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.medicationReminderPreference.findUnique({ where: { userId: ownerId } });
      if (before && before.pausedAll === data.pausedAll && before.detailedEmail === data.detailedEmail && before.emailInQuietHours === data.emailInQuietHours) return;
      await tx.medicationReminderPreference.upsert({ where: { userId: ownerId }, create: { userId: ownerId, ...data }, update: data });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'MEDICATION_REMINDER_PREFERENCES', metadata: { operation: 'medication_reminder_preferences_set', ...data } },
        tx,
      );
    });
    return this.preferences(ownerId);
  }

  /** Remind her again in a while. Only one already sent; nothing about the medicine or its schedule changes. */
  async snooze(ownerId: string, reminderId: string, minutes: number, now = new Date()) {
    const reminder = await this.prisma.medicationReminder.findFirst({ where: { id: reminderId, userId: ownerId } });
    if (!reminder) throw new NotFoundException('Reminder not found');
    if (reminder.status !== MedicationReminderStatus.SENT) throw new ConflictException('Only a reminder that has been sent can be snoozed');
    if (now.getTime() - reminder.scheduledFor.getTime() > SNOOZE_LIMIT_MS) throw new ConflictException('It is too long after this reminder’s time to snooze it');
    if (await this.prisma.medicationDoseLog.count({ where: { scheduleId: reminder.scheduleId, scheduledFor: reminder.scheduledFor } })) {
      throw new ConflictException('You have already recorded this dose');
    }
    const snoozedUntil = new Date(now.getTime() + minutes * 60_000);
    const changed = await this.prisma.medicationReminder.updateMany({
      where: { id: reminderId, status: MedicationReminderStatus.SENT, snoozeCount: reminder.snoozeCount },
      data: { status: MedicationReminderStatus.PLANNED, snoozedUntil, snoozeCount: reminder.snoozeCount + 1, reason: null },
    });
    if (changed.count !== 1) throw new ConflictException('This reminder has just changed. Reload and try again.');
    return { id: reminderId, scheduledFor: reminder.scheduledFor, snoozedUntil };
  }

  /**
   * "Taken" or "skipped" on a reminder (MED-033) records the dose for that scheduled time, by the dose rules. A dose she
   * already recorded is never overwritten; FEMME's own "not confirmed" one gives way to hers.
   */
  async answer(ownerId: string, reminderId: string, dto: AnswerReminderDto) {
    if (dto.status === 'SKIPPED' && dto.takenAt !== undefined) throw new BadRequestException('takenAt goes only with TAKEN');
    const reminder = await this.prisma.medicationReminder.findFirst({ where: { id: reminderId, userId: ownerId } });
    if (!reminder) throw new NotFoundException('Reminder not found');
    if (reminder.status === MedicationReminderStatus.CANCELLED) throw new ConflictException('This reminder was cancelled');

    const takenAt = dto.status === 'TAKEN' ? (dto.takenAt ?? new Date().toISOString()) : null;
    // refused before anything of FEMME's is taken away for it
    if (takenAt && new Date(takenAt).getTime() > Date.now() + CLOCK_TOLERANCE_MS) throw new BadRequestException('takenAt cannot be in the future');
    await this.recordAnswer(ownerId, reminder, dto.status, takenAt);
    // nothing further is sent for it
    await this.prisma.medicationReminder.updateMany({ where: { id: reminder.id, status: MedicationReminderStatus.PLANNED }, data: { status: MedicationReminderStatus.CANCELLED, reason: 'ANSWERED' } });
    return this.answered(reminder.id, dto.status);
  }

  /**
   * Her answer stands even if FEMME writes "missed", or the same request arrives, at that very moment: on a clash the
   * record is read again, FEMME's gives way, and her own identical one counts as done.
   */
  private async recordAnswer(
    ownerId: string,
    reminder: { medicationId: string; scheduleId: string; scheduledFor: Date },
    status: AnswerReminderDto['status'],
    takenAt: string | null,
  ): Promise<void> {
    const key = { scheduleId: reminder.scheduleId, scheduledFor: reminder.scheduledFor };
    for (let attempt = 1; ; attempt += 1) {
      const existing = await this.prisma.medicationDoseLog.findFirst({ where: key, select: { id: true, status: true, source: true } });
      if (existing && existing.source !== RecordSource.SYSTEM_GENERATED) {
        // the same answer again is a retry, not a second dose
        if (existing.status === status) return;
        throw new ConflictException('You have already recorded this dose. Change it in your dose history.');
      }
      try {
        if (existing) await this.doses.deleteDoseLog(ownerId, reminder.medicationId, existing.id);
        await this.doses.recordDose(ownerId, reminder.medicationId, { status, scheduleId: key.scheduleId, scheduledFor: key.scheduledFor.toISOString(), takenAt });
        return;
      } catch (error) {
        const clash = error instanceof ConflictException || (existing !== null && error instanceof NotFoundException);
        if (!clash || attempt >= ANSWER_ATTEMPTS) throw error;
      }
    }
  }

  private answered(reminderId: string, status: string) {
    return { reminderId, answer: { status, by: 'YOU' as const, confirmed: true } };
  }

  /** What became of each reminder of one medication, newest first (MED-034). */
  async history(ownerId: string, medicationId: string, query: { limit?: number; cursor?: string }, now = new Date()) {
    await this.own(ownerId, medicationId);
    const limit = query.limit ?? SHOWN;
    const past = { userId: ownerId, medicationId, OR: [{ scheduledFor: { lte: now } }, { status: { not: MedicationReminderStatus.PLANNED } }] };
    if (query.cursor && !(await this.prisma.medicationReminder.count({ where: { id: query.cursor, ...past } }))) {
      throw new BadRequestException('Unknown cursor');
    }
    const rows = await this.prisma.medicationReminder.findMany({
      where: past,
      orderBy: [{ scheduledFor: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    const [logs, deliveries] = await Promise.all([
      this.prisma.medicationDoseLog.findMany({
        where: { userId: ownerId, medicationId, scheduledFor: { in: page.map((row) => row.scheduledFor) } },
        select: { scheduleId: true, scheduledFor: true, status: true, source: true },
      }),
      this.notifications.deliveriesFor(ownerId, REMINDER_TYPE, page.map((row) => row.id)),
    ]);
    return {
      data: page.map((row) => {
        const log = logs.find((entry) => entry.scheduleId === row.scheduleId && entry.scheduledFor!.getTime() === row.scheduledFor.getTime());
        const bySystem = log?.source === RecordSource.SYSTEM_GENERATED;
        return {
          id: row.id,
          scheduledFor: row.scheduledFor,
          remindAt: row.remindAt,
          status: row.status,
          reason: row.reason,
          snoozeCount: row.snoozeCount,
          deliveries: deliveries.get(row.id) ?? [],
          answer: log ? { status: log.status, by: bySystem ? ('FEMME' as const) : ('YOU' as const), confirmed: !bySystem } : null,
        };
      }),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  /** Another person's medication answers as a missing one, whatever she has been given access to. */
  private async own(ownerId: string, medicationId: string): Promise<void> {
    if (!(await this.prisma.medication.count({ where: { id: medicationId, userId: ownerId } }))) {
      throw new NotFoundException('Medication not found');
    }
  }
}
