-- Rollback of 20261214120000_periods_stopped. Refused while anyone has made the statement: it is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PeriodsStoppedStatement") THEN
    RAISE EXCEPTION 'Rollback refused: periods-stopped statements exist';
  END IF;
END $$;
DROP TABLE "PeriodsStoppedStatement";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214120000_periods_stopped';
COMMIT;
