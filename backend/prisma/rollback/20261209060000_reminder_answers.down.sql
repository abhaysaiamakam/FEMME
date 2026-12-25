-- Reverses 20261209060000_reminder_answers. Refused while she has asked for missed records. Records already written stay.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MedicationReminderSetting" WHERE "recordMissed") THEN
    RAISE EXCEPTION 'Rollback refused: missed records are switched on';
  END IF;
END;
$$;

ALTER TABLE "MedicationReminderSetting" DROP CONSTRAINT "MedicationReminderSetting_missed";
ALTER TABLE "MedicationReminderSetting" DROP COLUMN "recordMissed", DROP COLUMN "missedAfterHours", DROP COLUMN "recordMissedSince";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209060000_reminder_answers';

COMMIT;
