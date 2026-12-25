-- M8.2 stage C (ADR-078, MED-033): her choice to record unanswered reminders as missed. Additive.

ALTER TABLE "MedicationReminderSetting"
  ADD COLUMN "recordMissed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "missedAfterHours" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN "recordMissedSince" TIMESTAMP(3);

ALTER TABLE "MedicationReminderSetting" ADD CONSTRAINT "MedicationReminderSetting_missed" CHECK (
  "missedAfterHours" BETWEEN 1 AND 12 AND (NOT "recordMissed" OR "recordMissedSince" IS NOT NULL)
);
