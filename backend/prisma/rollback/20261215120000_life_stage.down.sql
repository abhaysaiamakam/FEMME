-- Rollback of 20261215120000_life_stage. Refused while anyone has confirmed a stage: it is hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LifeStageEntry") THEN
    RAISE EXCEPTION 'Rollback refused: life-stage entries exist';
  END IF;
END $$;
DROP TABLE "LifeStageEntry";
DROP FUNCTION "femme_life_stage_fixed"();
DROP TYPE "LifeStageSupportKind";
DROP TYPE "LifeStage";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261215120000_life_stage';
COMMIT;
