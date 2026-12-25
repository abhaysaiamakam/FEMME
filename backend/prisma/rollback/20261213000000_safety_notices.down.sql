-- Rollback of 20261213000000_safety_notices. Refused while any notice exists (it would delete her history).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SafetyNotice") THEN
    RAISE EXCEPTION 'Rollback refused: safety notices exist';
  END IF;
END $$;
DROP TRIGGER "SymptomEntry_safety_notice_cleanup" ON "SymptomEntry";
DROP TRIGGER "Measurement_safety_notice_cleanup" ON "Measurement";
DROP TRIGGER "CycleRecord_safety_notice_cleanup" ON "CycleRecord";
DROP TRIGGER "BleedingDay_safety_notice_cleanup" ON "BleedingDay";
DROP FUNCTION "femme_safety_notice_cleanup"();
DROP TABLE "SafetyNotice";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261213000000_safety_notices';
COMMIT;
