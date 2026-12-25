-- Reverses 20261209070000_check_ins. Refused while she has check-in schedules or choices: they would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "CheckInSchedule") OR EXISTS (SELECT 1 FROM "CheckInPreference") THEN
    RAISE EXCEPTION 'Rollback refused: check-in schedules or choices exist';
  END IF;
END;
$$;

DROP TRIGGER "CheckInSchedule_cancel_check_ins" ON "CheckInSchedule";
DROP TRIGGER "CheckInSchedule_condition_is_hers" ON "CheckInSchedule";
DROP TABLE "CheckInOccurrence", "CheckInPreference", "CheckInSchedule";
DROP FUNCTION "femme_cancel_check_ins_of_schedule"();
DROP FUNCTION "femme_check_in_condition_is_hers"();
DROP TYPE "CheckInOccurrenceStatus";
DROP TYPE "CheckInFrequency";
DROP TYPE "TrackingKind";
DROP TYPE "CheckInKind";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209070000_check_ins';

COMMIT;
