-- Rolls back M13.4 stage C's FIXED answers. Refused while any trace records one.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiTrace" WHERE "answerSource" = 'FIXED') THEN
    RAISE EXCEPTION 'Rollback refused: AI traces record fixed answers';
  END IF;
END $$;
ALTER TABLE "AiTrace" DROP CONSTRAINT "AiTrace_answerSource_known", DROP CONSTRAINT "AiTrace_fallback_only_for_fallback";
ALTER TABLE "AiTrace"
  ADD CONSTRAINT "AiTrace_answerSource_known" CHECK ("answerSource" IS NULL OR "answerSource" IN ('MODEL', 'FALLBACK')),
  ADD CONSTRAINT "AiTrace_fallback_only_for_fallback" CHECK ("fallbackReason" IS NULL OR "answerSource" = 'FALLBACK');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218330000_ai_answer_fixed';
COMMIT;
