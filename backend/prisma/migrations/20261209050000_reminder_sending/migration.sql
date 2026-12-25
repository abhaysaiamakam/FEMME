-- M8.2 stage B (ADR-078): sending, snooze, pause and her preferences. Additive.

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MedicationReminderStatus" ADD VALUE IF NOT EXISTS 'SENT';
ALTER TYPE "MedicationReminderStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "MedicationReminderStatus" ADD VALUE IF NOT EXISTS 'SUPPRESSED';

-- AlterTable
ALTER TABLE "MedicationReminder" ADD COLUMN     "reason" VARCHAR(32),
ADD COLUMN     "snoozeCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "snoozedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MedicationReminderSetting" ADD COLUMN     "paused" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MedicationReminderPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pausedAll" BOOLEAN NOT NULL DEFAULT false,
    "detailedEmail" BOOLEAN NOT NULL DEFAULT false,
    "emailInQuietHours" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationReminderPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MedicationReminderPreference_userId_key" ON "MedicationReminderPreference"("userId");

-- AddForeignKey
ALTER TABLE "MedicationReminderPreference" ADD CONSTRAINT "MedicationReminderPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MedicationReminder" ADD CONSTRAINT "MedicationReminder_snooze" CHECK ("snoozeCount" >= 0);

-- A snoozed reminder waits past its scheduled time: a change must cancel that one too.
CREATE OR REPLACE FUNCTION "femme_cancel_reminders_of_schedule"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "scheduleId" = NEW."id" AND "status" = 'PLANNED'
      AND ("scheduledFor" >= (now() AT TIME ZONE 'UTC') OR "snoozedUntil" >= (now() AT TIME ZONE 'UTC'));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "femme_cancel_reminders_of_medication"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "medicationId" = NEW."id" AND "status" = 'PLANNED'
      AND ("scheduledFor" >= (now() AT TIME ZONE 'UTC') OR "snoozedUntil" >= (now() AT TIME ZONE 'UTC'));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
