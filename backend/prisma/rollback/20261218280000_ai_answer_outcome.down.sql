-- Rolls back M13.3 stage C. Refused while any trace holds a recorded answer outcome: it is the record of how FEMME AI's answer was made safe.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiTrace" WHERE "answerSource" IS NOT NULL OR "screenState" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: AI answer outcomes exist';
  END IF;
END $$;
ALTER TABLE "AiTrace"
  DROP CONSTRAINT "AiTrace_counts_nonnegative",
  DROP CONSTRAINT "AiTrace_fallback_only_for_fallback",
  DROP CONSTRAINT "AiTrace_answerSource_known",
  DROP COLUMN "screenState", DROP COLUMN "screenLevel", DROP COLUMN "screenReasons", DROP COLUMN "matchedRules",
  DROP COLUMN "guidanceShown", DROP COLUMN "guidanceMissing", DROP COLUMN "answerSource", DROP COLUMN "fallbackReason",
  DROP COLUMN "guardReasons", DROP COLUMN "citedCount", DROP COLUMN "promptVersion", DROP COLUMN "modelMs";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218280000_ai_answer_outcome';
COMMIT;
