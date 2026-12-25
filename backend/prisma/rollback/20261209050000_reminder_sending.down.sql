-- Reverses 20261209050000_reminder_sending. Refused while she has preferences or pauses. Reminder history keeps only
-- planned and cancelled: sent, expired and held ones become cancelled. The new enum values stay in the type (unused).

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MedicationReminderPreference") OR EXISTS (SELECT 1 FROM "MedicationReminderSetting" WHERE "paused") THEN
    RAISE EXCEPTION 'Rollback refused: reminder preferences or pauses exist';
  END IF;
END;
$$;

UPDATE "MedicationReminder" SET "status" = 'CANCELLED' WHERE "status"::text IN ('SENT', 'EXPIRED', 'SUPPRESSED');
ALTER TABLE "MedicationReminder" DROP CONSTRAINT "MedicationReminder_snooze";
ALTER TABLE "MedicationReminder" DROP COLUMN "reason", DROP COLUMN "snoozeCount", DROP COLUMN "snoozedUntil";
ALTER TABLE "MedicationReminderSetting" DROP COLUMN "paused";
DROP TABLE "MedicationReminderPreference";

CREATE OR REPLACE FUNCTION "femme_cancel_reminders_of_schedule"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "scheduleId" = NEW."id" AND "status" = 'PLANNED' AND "scheduledFor" >= (now() AT TIME ZONE 'UTC');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "femme_cancel_reminders_of_medication"() RETURNS trigger AS $$
BEGIN
  UPDATE "MedicationReminder" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "medicationId" = NEW."id" AND "status" = 'PLANNED' AND "scheduledFor" >= (now() AT TIME ZONE 'UTC');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209050000_reminder_sending';

COMMIT;
