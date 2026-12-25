import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { MedicationReminderStatus, MedicationStatus } from '../../generated/prisma/client.js';
import { occurrences } from './occurrences.js';
import { withinMedication } from './within-medication.js';

/** How far ahead reminders are planned. */
export const HORIZON_MS = 24 * 3_600_000;
const PASS_BATCH = 200;
const MINUTE_MS = 60_000;

/**
 * Turns active schedules into the reminders of the next day, and cancels those that no longer hold (M8.2, MED-030).
 * It reads medications and schedules and writes only reminders (MED-035). Nothing is sent from here.
 */
@Injectable()
export class ReminderPlannerService {
  private readonly logger = new Logger(ReminderPlannerService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Brings the coming reminders of one medication into line with what holds now. */
  async planMedication(medicationId: string, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // One planning per medication at a time; then the rows it reads are held, in the order that changes lock them,
      // so a schedule edited at the same moment is not planned from its old form.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reminders:${medicationId}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "Medication" WHERE "id" = ${medicationId} FOR SHARE`;
      await tx.$queryRaw`SELECT "id" FROM "MedicationSchedule" WHERE "medicationId" = ${medicationId} FOR SHARE`;
      const medication = await tx.medication.findUnique({
        where: { id: medicationId },
        include: { reminderSetting: true, schedules: true, user: { select: { status: true, deletedAt: true } } },
      });
      if (!medication) return;

      const setting = medication.reminderSetting;
      const wanted = new Map<string, { scheduleId: string; scheduledFor: Date; remindAt: Date }>();
      const holds = setting?.enabled && medication.status === MedicationStatus.ACTIVE && medication.user.status === 'ACTIVE' && !medication.user.deletedAt;
      if (holds) {
        const lead = setting.leadMinutes * MINUTE_MS;
        const to = new Date(now.getTime() + HORIZON_MS + lead);
        for (const schedule of medication.schedules.filter((row) => row.isActive)) {
          let times: Date[];
          try {
            times = occurrences(schedule, now, to);
          } catch {
            this.logger.warn({ msg: 'schedule could not be read', scheduleId: schedule.id });
            continue;
          }
          const recorded = await tx.medicationDoseLog.findMany({ where: { scheduleId: schedule.id, scheduledFor: { in: times } }, select: { scheduledFor: true } });
          const done = new Set(recorded.map((row) => row.scheduledFor!.getTime()));
          for (const scheduledFor of times.filter((time) => !done.has(time.getTime()) && withinMedication(time, medication))) {
            wanted.set(`${schedule.id}:${scheduledFor.getTime()}`, { scheduleId: schedule.id, scheduledFor, remindAt: new Date(scheduledFor.getTime() - lead) });
          }
        }
      }

      const existing = await tx.medicationReminder.findMany({ where: { medicationId, scheduledFor: { gte: now } } });
      const cancel: string[] = [];
      for (const row of existing) {
        const key = `${row.scheduleId}:${row.scheduledFor.getTime()}`;
        const target = wanted.get(key);
        wanted.delete(key);
        if (!target) {
          if (row.status === MedicationReminderStatus.PLANNED) cancel.push(row.id);
        } else if (
          // Only what was cancelled comes back: one already sent, expired or held is never planned a second time.
          row.status === MedicationReminderStatus.CANCELLED ||
          (row.status === MedicationReminderStatus.PLANNED && row.remindAt.getTime() !== target.remindAt.getTime())
        ) {
          await tx.medicationReminder.update({ where: { id: row.id }, data: { status: MedicationReminderStatus.PLANNED, remindAt: target.remindAt, snoozedUntil: null, reason: null } });
        }
      }
      if (cancel.length) await tx.medicationReminder.updateMany({ where: { id: { in: cancel } }, data: { status: MedicationReminderStatus.CANCELLED } });
      if (wanted.size) {
        await tx.medicationReminder.createMany({ data: [...wanted.values()].map((row) => ({ ...row, userId: medication.userId, medicationId })), skipDuplicates: true });
      }
    });
  }

  /** Every medication she asked to be reminded about. One that fails is left for the next pass and stops nothing. */
  async planAll(now = new Date()): Promise<{ planned: number; failed: number }> {
    let cursor: string | undefined;
    let planned = 0;
    let failed = 0;
    for (;;) {
      const batch = await this.prisma.medicationReminderSetting.findMany({
        where: { enabled: true, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: PASS_BATCH,
        select: { id: true, medicationId: true },
      });
      for (const setting of batch) {
        try {
          await this.planMedication(setting.medicationId, now);
          planned += 1;
        } catch (error) {
          failed += 1;
          this.logger.warn({ msg: 'reminder planning failed', settingId: setting.id, error: error instanceof Error ? error.name : 'unknown' });
        }
      }
      if (batch.length < PASS_BATCH) return { planned, failed };
      cursor = batch[batch.length - 1].id;
    }
  }
}
