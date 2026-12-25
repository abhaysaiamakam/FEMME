-- Reverses 20261209040000_medication_reminders. Refused while she has reminder choices: they would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MedicationReminderSetting") THEN
    RAISE EXCEPTION 'Rollback refused: medication reminder choices exist';
  END IF;
END;
$$;

DROP TRIGGER "Medication_cancel_reminders" ON "Medication";
DROP TRIGGER "MedicationSchedule_cancel_reminders" ON "MedicationSchedule";
DROP TABLE "MedicationReminder", "MedicationReminderSetting";
DROP FUNCTION "femme_cancel_reminders_of_medication"();
DROP FUNCTION "femme_cancel_reminders_of_schedule"();
DROP TYPE "MedicationReminderStatus";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209040000_medication_reminders';

COMMIT;
