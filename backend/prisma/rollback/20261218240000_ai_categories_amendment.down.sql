-- Rolls back M13.2 stage A amendment A1. Refused while any woman has chosen either new kind: her choice is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiSetting" WHERE "categories" && ARRAY['MEASUREMENTS', 'PROFILE']::"AiCategory"[]) THEN
    RAISE EXCEPTION 'Rollback refused: AI category choices include the amended kinds';
  END IF;
END $$;
ALTER TYPE "AiCategory" RENAME TO "AiCategory_old";
CREATE TYPE "AiCategory" AS ENUM ('REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'LIFESTYLE', 'PREGNANCY', 'JOURNAL', 'BEHAVIOUR');
ALTER TABLE "AiSetting" ALTER COLUMN "categories" DROP DEFAULT;
ALTER TABLE "AiSetting" ALTER COLUMN "categories" TYPE "AiCategory"[] USING "categories"::text[]::"AiCategory"[];
ALTER TABLE "AiSetting" ALTER COLUMN "categories" SET DEFAULT ARRAY[]::"AiCategory"[];
DROP TYPE "AiCategory_old";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218240000_ai_categories_amendment';
COMMIT;
