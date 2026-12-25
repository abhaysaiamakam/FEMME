-- Rolls back the pregnancy tools and feeding category. Refused while any woman has chosen it or any trace records it: her choice is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiSetting" WHERE "categories" && ARRAY['PREGNANCY_TRACKING']::"AiCategory"[])
     OR EXISTS (SELECT 1 FROM "AiTrace" WHERE "needs" && ARRAY['PREGNANCY_TRACKING']::"AiCategory"[] OR "used" && ARRAY['PREGNANCY_TRACKING']::"AiCategory"[]) THEN
    RAISE EXCEPTION 'Rollback refused: AI category choices or traces include the pregnancy tracking kind';
  END IF;
END $$;
ALTER TYPE "AiCategory" RENAME TO "AiCategory_old";
CREATE TYPE "AiCategory" AS ENUM ('REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'LIFESTYLE', 'PREGNANCY', 'JOURNAL', 'BEHAVIOUR', 'MEASUREMENTS', 'PROFILE', 'DOCUMENT_EXTRACTS');
ALTER TABLE "AiSetting" ALTER COLUMN "categories" DROP DEFAULT;
ALTER TABLE "AiSetting" ALTER COLUMN "categories" TYPE "AiCategory"[] USING "categories"::text[]::"AiCategory"[];
ALTER TABLE "AiSetting" ALTER COLUMN "categories" SET DEFAULT ARRAY[]::"AiCategory"[];
ALTER TABLE "AiTrace" ALTER COLUMN "needs" DROP DEFAULT, ALTER COLUMN "used" DROP DEFAULT;
ALTER TABLE "AiTrace" ALTER COLUMN "needs" TYPE "AiCategory"[] USING "needs"::text[]::"AiCategory"[], ALTER COLUMN "used" TYPE "AiCategory"[] USING "used"::text[]::"AiCategory"[];
ALTER TABLE "AiTrace" ALTER COLUMN "needs" SET DEFAULT ARRAY[]::"AiCategory"[], ALTER COLUMN "used" SET DEFAULT ARRAY[]::"AiCategory"[];
DROP TYPE "AiCategory_old";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261223100000_ai_pregnancy_tracking';
COMMIT;
