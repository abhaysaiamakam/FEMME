-- M8.2 stage A (ADR-078): her reminder choice per medication and the reminders planned from schedules. Additive.

-- CreateEnum
CREATE TYPE "MedicationReminderStatus" AS ENUM ('PLANNED', 'CANCELLED');

-- CreateTable
CREATE TABLE "MedicationReminderSetting" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "leadMinutes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationReminderSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "remindAt" TIMESTAMP(3) NOT NULL,
    "status" "MedicationReminderStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MedicationReminderSetting_medicationId_key" ON "MedicationReminderSetting"("medicationId");

-- CreateIndex
CREATE INDEX "MedicationReminderSetting_enabled_id_idx" ON "MedicationReminderSetting"("enabled", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationReminderSetting_medicationId_userId_key" ON "MedicationReminderSetting"("medicationId", "userId");

-- CreateIndex
CREATE INDEX "MedicationReminder_status_remindAt_idx" ON "MedicationReminder"("status", "remindAt");

-- CreateIndex
CREATE INDEX "MedicationReminder_userId_scheduledFor_idx" ON "MedicationReminder"("userId", "scheduledFor");

-- CreateIndex
CREATE INDEX "MedicationReminder_medicationId_idx" ON "MedicationReminder"("medicationId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationReminder_scheduleId_scheduledFor_key" ON "MedicationReminder"("scheduleId", "scheduledFor");

-- AddForeignKey
ALTER TABLE "MedicationReminderSetting" ADD CONSTRAINT "MedicationReminderSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReminderSetting" ADD CONSTRAINT "MedicationReminderSetting_medicationId_userId_fkey" FOREIGN KEY ("medicationId", "userId") REFERENCES "Medication"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReminder" ADD CONSTRAINT "MedicationReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReminder" ADD CONSTRAINT "MedicationReminder_medicationId_userId_fkey" FOREIGN KEY ("medicationId", "userId") REFERENCES "Medication"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReminder" ADD CONSTRAINT "MedicationReminder_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "MedicationSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MedicationReminderSetting" ADD CONSTRAINT "MedicationReminderSetting_lead" CHECK ("leadMinutes" BETWEEN 0 AND 120);
ALTER TABLE "MedicationReminder" ADD CONSTRAINT "MedicationReminder_order" CHECK ("remindAt" <= "scheduledFor");

-- A change of schedule or a medication no longer active cancels what is still to come, at once and whoever makes the
-- change. The planner then plans again from what holds. Nothing here writes a schedule or a medication (MED-035).
CREATE FUNCTION "femme_cancel_reminders_of_schedule"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "scheduleId" = NEW."id" AND "status" = 'PLANNED' AND "scheduledFor" >= (now() AT TIME ZONE 'UTC');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MedicationSchedule_cancel_reminders"
  AFTER UPDATE ON "MedicationSchedule"
  FOR EACH ROW
  WHEN (ROW(OLD."frequencyType", OLD."timesOfDay", OLD."daysOfWeek", OLD."intervalDays", OLD."startsAt", OLD."endsAt", OLD."timezone", OLD."isActive")
        IS DISTINCT FROM
        ROW(NEW."frequencyType", NEW."timesOfDay", NEW."daysOfWeek", NEW."intervalDays", NEW."startsAt", NEW."endsAt", NEW."timezone", NEW."isActive"))
  EXECUTE FUNCTION "femme_cancel_reminders_of_schedule"();

CREATE FUNCTION "femme_cancel_reminders_of_medication"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "medicationId" = NEW."id" AND "status" = 'PLANNED' AND "scheduledFor" >= (now() AT TIME ZONE 'UTC');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Medication_cancel_reminders"
  AFTER UPDATE OF "status" ON "Medication"
  FOR EACH ROW
  WHEN (NEW."status" <> 'ACTIVE' AND OLD."status" IS DISTINCT FROM NEW."status")
  EXECUTE FUNCTION "femme_cancel_reminders_of_medication"();
