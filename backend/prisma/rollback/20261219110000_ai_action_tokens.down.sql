-- Rolls back M13.6 stage A's confirmation tokens. Refused while any token exists.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiActionToken") THEN
    RAISE EXCEPTION 'Rollback refused: AI action tokens exist';
  END IF;
END $$;
DROP TABLE "AiActionToken";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261219110000_ai_action_tokens';
COMMIT;
