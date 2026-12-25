-- Rolls back M13.1 stage C. Refused while any memory item or any AI choice made in this stage exists: they are hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiMemoryItem") OR EXISTS (SELECT 1 FROM "AiSetting" WHERE "memoryEnabled" OR "categoriesChosen") THEN
    RAISE EXCEPTION 'Rollback refused: AI memory or AI category choices exist';
  END IF;
END $$;
DROP TABLE "AiMemoryItem";
ALTER TABLE "AiSetting" DROP COLUMN "categoriesChosen";
ALTER TABLE "AiSetting" DROP COLUMN "categories";
ALTER TABLE "AiSetting" DROP COLUMN "memoryEnabled";
DROP TYPE "AiMemoryKind";
DROP TYPE "AiCategory";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218200000_ai_memory_categories';
COMMIT;
