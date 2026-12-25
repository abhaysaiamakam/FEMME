-- Rolls back M13.5 stage A's drafts. Refused while any draft exists: it holds what a woman said and what FEMME prepared from it.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiRecordDraft") THEN
    RAISE EXCEPTION 'Rollback refused: AI record drafts exist';
  END IF;
END $$;
ALTER TABLE "AiMessage" DROP CONSTRAINT "AiMessage_draft_assistant_only";
ALTER TABLE "AiMessage" DROP COLUMN "draftId";
DROP TABLE "AiRecordDraft";
DROP TYPE "AiDraftStatus";
DROP TYPE "AiDraftKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261219100000_ai_record_drafts';
COMMIT;
