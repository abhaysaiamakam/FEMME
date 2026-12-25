-- Rollback of 20261207190000_bleeding_days. Refused while any daily bleeding entry exists (it would delete her records).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "BleedingDay") THEN
    RAISE EXCEPTION 'Rollback refused: daily bleeding records exist';
  END IF;
END $$;
DROP TABLE "BleedingDay";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207190000_bleeding_days';
COMMIT;
