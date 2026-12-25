-- Rollback of 20261214040000_pmdd_days. Refused while any daily entry exists (it would delete what she recorded).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PmddDay") THEN
    RAISE EXCEPTION 'Rollback refused: PMDD daily entries exist';
  END IF;
END $$;
DROP TABLE "PmddDay";
DROP TYPE "DailyLevel";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214040000_pmdd_days';
COMMIT;
