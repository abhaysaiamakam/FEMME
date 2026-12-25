import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { MedicationDosesService } from '../medications/medication-doses.service.js';
import { REMINDER_TYPE } from './reminder-sender.service.js';

/** Never reaches further back than this, however long nothing ran. */
const LOOK_BACK_MS = 48 * 3_600_000;
const BATCH = 200;

/**
 * Records an unanswered reminder as missed, only where she asked for it (M8.2, MED-033, D7). Only for a reminder that was
 * actually sent: one that expired or was held never reached her, so calling its dose missed would be a guess upon a guess.
 * SENT on the reminder means handed to notifications, so a delivery of it must also have succeeded (TD-123).
 */
@Injectable()
export class ReminderMissedService {
  private readonly logger = new Logger(ReminderMissedService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly doses: MedicationDosesService,
  ) {}

  async recordDue(now = new Date()): Promise<number> {
    const due = await this.prisma.$queryRaw<Array<{ id: string; userId: string; medicationId: string; scheduleId: string; scheduledFor: Date }>>`
      SELECT r."id", r."userId", r."medicationId", r."scheduleId", r."scheduledFor"
      FROM "MedicationReminder" r
      JOIN "MedicationReminderSetting" s ON s."medicationId" = r."medicationId"
      JOIN "Medication" m ON m."id" = r."medicationId"
      JOIN "MedicationSchedule" c ON c."id" = r."scheduleId"
      JOIN "User" u ON u."id" = r."userId"
      WHERE r."status" = 'SENT' AND s."enabled" AND s."recordMissed" AND NOT s."paused"
        AND m."status" = 'ACTIVE' AND c."isActive" AND u."status" = 'ACTIVE' AND u."deletedAt" IS NULL
        AND r."scheduledFor" >= s."recordMissedSince" AND r."scheduledFor" >= ${new Date(now.getTime() - LOOK_BACK_MS)}
        AND r."scheduledFor" + make_interval(hours => s."missedAfterHours") <= ${now}
        AND EXISTS (
          SELECT 1 FROM "Notification" n JOIN "NotificationDelivery" x ON x."notificationId" = n."id"
          WHERE n."userId" = r."userId" AND n."type" = ${REMINDER_TYPE} AND n."subjectRef" = r."id" AND x."status" = 'SENT')
        AND NOT EXISTS (SELECT 1 FROM "MedicationDoseLog" d WHERE d."scheduleId" = r."scheduleId" AND d."scheduledFor" = r."scheduledFor")
      ORDER BY r."scheduledFor", r."id" LIMIT ${BATCH}`;
    let recorded = 0;
    for (const { id, ...dose } of due) {
      try {
        if (await this.doses.recordMissedBySystem(dose)) recorded += 1;
      } catch (error) {
        this.logger.warn({ msg: 'missed record could not be written', reminderId: id, error: error instanceof Error ? error.name : 'unknown' });
      }
    }
    return recorded;
  }
}
