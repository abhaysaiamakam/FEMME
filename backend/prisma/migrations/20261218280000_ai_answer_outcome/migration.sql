-- M13.3 stage C (frozen plan D9): what the safety pipeline did for a request, added to its trace. Additive: nullable or defaulted columns on
-- "AiTrace". **Counts and codes only**: never the question, the answer or any text of a record. A trace written before this keeps null.

BEGIN;

ALTER TABLE "AiTrace"
  ADD COLUMN "screenState" VARCHAR(16),
  ADD COLUMN "screenLevel" VARCHAR(24),
  ADD COLUMN "screenReasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "matchedRules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "guidanceShown" INTEGER,
  ADD COLUMN "guidanceMissing" INTEGER,
  ADD COLUMN "answerSource" VARCHAR(12),
  ADD COLUMN "fallbackReason" VARCHAR(32),
  ADD COLUMN "guardReasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "citedCount" INTEGER,
  ADD COLUMN "promptVersion" VARCHAR(32),
  ADD COLUMN "modelMs" INTEGER;

ALTER TABLE "AiTrace"
  ADD CONSTRAINT "AiTrace_answerSource_known" CHECK ("answerSource" IS NULL OR "answerSource" IN ('MODEL', 'FALLBACK')),
  ADD CONSTRAINT "AiTrace_fallback_only_for_fallback" CHECK ("fallbackReason" IS NULL OR "answerSource" = 'FALLBACK'),
  ADD CONSTRAINT "AiTrace_counts_nonnegative" CHECK (COALESCE("guidanceShown", 0) >= 0 AND COALESCE("guidanceMissing", 0) >= 0 AND COALESCE("citedCount", 0) >= 0 AND COALESCE("modelMs", 0) >= 0);

COMMIT;
