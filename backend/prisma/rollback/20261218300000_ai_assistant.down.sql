-- Rolls back M13.4 stage A. Refused while any message carries an assistant link or a client id, or any trace records cited tokens:
-- they are the record of how an answer was made and how a retry was recognised.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiMessage" WHERE "clientMessageId" IS NOT NULL OR "replyToId" IS NOT NULL OR "traceId" IS NOT NULL OR "answerSource" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "AiTrace" WHERE cardinality("cited") > 0) THEN
    RAISE EXCEPTION 'Rollback refused: assistant messages or cited records exist';
  END IF;
END $$;
ALTER TABLE "AiTrace" DROP COLUMN "cited";
DROP INDEX "AiMessage_replyToId_key";
DROP INDEX "AiMessage_conversationId_clientMessageId_key";
ALTER TABLE "AiMessage" DROP CONSTRAINT "AiMessage_assistant_fields", DROP CONSTRAINT "AiMessage_answerSource_known";
ALTER TABLE "AiMessage" DROP COLUMN "answerSource", DROP COLUMN "traceId", DROP COLUMN "replyToId", DROP COLUMN "clientMessageId";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218300000_ai_assistant';
COMMIT;
