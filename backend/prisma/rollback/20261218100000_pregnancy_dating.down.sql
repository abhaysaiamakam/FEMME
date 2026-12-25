-- Rollback of 20261218100000_pregnancy_dating. Refused while anyone has entered a dating basis: it is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PregnancyDating") THEN
    RAISE EXCEPTION 'Rollback refused: pregnancy dating entries exist';
  END IF;
END $$;
DROP TABLE "PregnancyDating";
DROP FUNCTION "femme_pregnancy_dating_fixed"();
DROP INDEX "Pregnancy_id_userId_key";
DROP TYPE "PregnancyDatingBasis";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218100000_pregnancy_dating';
COMMIT;
