-- M13.4 stage C (frozen plan D6, D12): an answer FEMME wrote without a model because nothing was recorded for the question, or because it is a
-- visit sheet of her own records, is recorded as FIXED. Additive: the allowed values of two checks widen by one.
BEGIN;
ALTER TABLE "AiTrace" DROP CONSTRAINT "AiTrace_answerSource_known", DROP CONSTRAINT "AiTrace_fallback_only_for_fallback";
ALTER TABLE "AiTrace"
  ADD CONSTRAINT "AiTrace_answerSource_known" CHECK ("answerSource" IS NULL OR "answerSource" IN ('MODEL', 'FALLBACK', 'FIXED')),
  ADD CONSTRAINT "AiTrace_fallback_only_for_fallback" CHECK ("fallbackReason" IS NULL OR "answerSource" IN ('FALLBACK', 'FIXED'));
COMMIT;
