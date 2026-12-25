-- Rolls back M13.4 stage B. Refused while any trace records the reviewed content an answer showed.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiTrace" WHERE cardinality("education") > 0) THEN
    RAISE EXCEPTION 'Rollback refused: AI traces record reviewed content';
  END IF;
END $$;
ALTER TABLE "AiTrace" DROP COLUMN "education";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218310000_ai_trace_education';
COMMIT;
