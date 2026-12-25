-- Rollback of 20261218120000_pregnancy_milestone. Refused while anyone has noted a milestone: it is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PregnancyMilestone") THEN
    RAISE EXCEPTION 'Rollback refused: pregnancy milestones exist';
  END IF;
END $$;
DROP TABLE "PregnancyMilestone";
DROP FUNCTION "femme_pregnancy_milestone_fixed"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218120000_pregnancy_milestone';
COMMIT;
