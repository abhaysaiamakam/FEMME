-- Rollback of 20261214010000_skin_hair_details. Refused while any detail exists (it would delete what she recorded).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SkinHairDetail") THEN
    RAISE EXCEPTION 'Rollback refused: skin and hair details exist';
  END IF;
END $$;
DROP TABLE "SkinHairDetail";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214010000_skin_hair_details';
COMMIT;
