-- Rollback of 20261218140000_pregnancy_body_change. Refused while anyone has noted a body change: it is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PregnancyBodyChange") THEN
    RAISE EXCEPTION 'Rollback refused: pregnancy body-change entries exist';
  END IF;
END $$;
DROP TABLE "PregnancyBodyChange";
DROP FUNCTION "femme_pregnancy_body_change_fixed"();
DROP TYPE "PregnancyBodyChangeCategory";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218140000_pregnancy_body_change';
COMMIT;
