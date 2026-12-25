-- Rolls back M13.2 stage C. Refused while any trace exists: a trace is the record of what FEMME AI was given for her.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiTrace") THEN
    RAISE EXCEPTION 'Rollback refused: AI traces exist';
  END IF;
END $$;
DROP TABLE "AiTrace";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218260000_ai_trace';
COMMIT;
