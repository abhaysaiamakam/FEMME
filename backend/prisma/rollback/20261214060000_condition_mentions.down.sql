-- Rollback of 20261214060000_condition_mentions. Refused while she has answered or been linked (it would lose that).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ConditionPromptRefusal") OR EXISTS (SELECT 1 FROM "DocumentConditionMention" WHERE "answer" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "MedicalCondition" WHERE "sourceDocumentId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: her answers or document links exist';
  END IF;
END $$;
ALTER TABLE "MedicalCondition" DROP COLUMN "sourceDocumentId";
DROP TABLE "DocumentConditionMention";
DROP TABLE "ConditionPromptRefusal";
DROP TYPE "ConditionMentionAnswer";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214060000_condition_mentions';
COMMIT;
