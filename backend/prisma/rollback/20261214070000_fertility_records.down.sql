-- Rollback of 20261214070000_fertility_records. Refused while any of her records or links exist (it would delete them).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "TryingPeriod") OR EXISTS (SELECT 1 FROM "PregnancyTest") OR EXISTS (SELECT 1 FROM "AttemptDay")
     OR EXISTS (SELECT 1 FROM "FertilityLogSetting") OR EXISTS (SELECT 1 FROM "FertilityDocument") THEN
    RAISE EXCEPTION 'Rollback refused: fertility records exist';
  END IF;
END $$;
DROP TABLE "TryingPeriod", "PregnancyTest", "AttemptDay", "FertilityLogSetting", "FertilityDocument";
DROP TYPE "TryingEnding", "PregnancyTestResult";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214070000_fertility_records';
COMMIT;
