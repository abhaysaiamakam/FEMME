-- Rollback of 20261218160000_pregnancy_photo. Refused while anyone has kept a photograph: it is hers, and its file is in storage.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PregnancyPhoto") THEN
    RAISE EXCEPTION 'Rollback refused: pregnancy photos exist';
  END IF;
END $$;
DROP TABLE "PregnancyPhoto";
DROP FUNCTION "femme_pregnancy_photo_fixed"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218160000_pregnancy_photo';
COMMIT;
