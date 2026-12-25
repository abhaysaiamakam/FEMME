-- Rollback of 20261208100000_duplicate_decisions. Refused while any decision exists (it would lose her choices).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DuplicateDecision") THEN
    RAISE EXCEPTION 'Rollback refused: duplicate decisions exist';
  END IF;
END $$;
DROP TABLE "DuplicateDecision";
DROP FUNCTION "femme_duplicate_decision_guard"();
DROP TYPE "DuplicateChoice";
DROP TYPE "DuplicateRecordType";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208100000_duplicate_decisions';
COMMIT;
