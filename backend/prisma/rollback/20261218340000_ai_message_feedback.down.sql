-- Rolls back M13.4 stage E's feedback. Refused while any feedback exists: it is what a woman told FEMME about an answer.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiMessageFeedback") THEN
    RAISE EXCEPTION 'Rollback refused: AI answer feedback exists';
  END IF;
END $$;
DROP TABLE "AiMessageFeedback";
DROP TYPE "AiFeedbackRating";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218340000_ai_message_feedback';
COMMIT;
