-- Rollback of 20261221150000_safety_notice_check_in (H3 stage C): refuses while a check-in notice exists, then restores the four kinds.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "SafetyNotice" WHERE "recordKind" = 'CHECK_IN') THEN
    RAISE EXCEPTION 'Check-in notices exist; remove them first';
  END IF;
END $$;
DROP TRIGGER "WellbeingCheckIn_safety_notice_cleanup" ON "WellbeingCheckIn";
ALTER TABLE "SafetyNotice" DROP CONSTRAINT "SafetyNotice_kind";
ALTER TABLE "SafetyNotice" ADD CONSTRAINT "SafetyNotice_kind" CHECK ("recordKind" IN ('SYMPTOM', 'MEASUREMENT', 'CYCLE', 'BLEEDING'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221150000_safety_notice_check_in';
COMMIT;
