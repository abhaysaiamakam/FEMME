-- Rollback of 20261207110000_term_coding: drops the coding columns, their checks and the enum.
-- The text she entered was never changed, so nothing of what she wrote is lost.
BEGIN;
ALTER TABLE "SymptomEntry" DROP CONSTRAINT IF EXISTS "SymptomEntry_term_mapping_check";
ALTER TABLE "MedicalCondition" DROP CONSTRAINT IF EXISTS "MedicalCondition_term_mapping_check";
ALTER TABLE "ReproductiveObservation" DROP CONSTRAINT IF EXISTS "ReproductiveObservation_indicator_check";
ALTER TABLE "SymptomEntry" DROP COLUMN IF EXISTS "termVocabulary", DROP COLUMN IF EXISTS "termCode", DROP COLUMN IF EXISTS "termDisplay", DROP COLUMN IF EXISTS "termVersion", DROP COLUMN IF EXISTS "termMapping";
ALTER TABLE "MedicalCondition" DROP COLUMN IF EXISTS "termVocabulary", DROP COLUMN IF EXISTS "termCode", DROP COLUMN IF EXISTS "termDisplay", DROP COLUMN IF EXISTS "termVersion", DROP COLUMN IF EXISTS "termMapping";
ALTER TABLE "ReproductiveObservation" DROP COLUMN IF EXISTS "indicatorCode", DROP COLUMN IF EXISTS "indicatorVersion";
DROP TYPE IF EXISTS "TermMapping";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207110000_term_coding';
COMMIT;
