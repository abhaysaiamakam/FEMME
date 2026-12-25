-- Rolls back M13.1 stage B. Refused while any conversation, message or setting exists: they are hers and are never dropped silently.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiMessage") OR EXISTS (SELECT 1 FROM "AiConversation") OR EXISTS (SELECT 1 FROM "AiSetting") THEN
    RAISE EXCEPTION 'Rollback refused: AI conversations or settings exist';
  END IF;
END $$;
DROP TRIGGER "AiMessage_append_only" ON "AiMessage";
DROP FUNCTION "AiMessage_append_only"();
DROP TABLE "AiMessage";
DROP TABLE "AiConversation";
DROP TABLE "AiSetting";
DROP TYPE "AiMessageRole";
DROP TYPE "AiRetention";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218180000_ai_conversations';
COMMIT;
