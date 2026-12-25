-- Rollback of M7.2 migration 20261206150000_cycle_prediction_projection.
-- Refuses, changing nothing, while any prediction is linked to a finding: projected predictions are derived
-- health information and are never dropped silently.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "CyclePrediction" WHERE "findingId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: predictions projected from findings exist (M7.2 plan §7)';
  END IF;
END $$;

DROP TRIGGER "HealthConsent_cycle_prediction_request" ON "HealthConsent";
DROP TRIGGER "ContraceptionPeriod_cycle_prediction_request" ON "ContraceptionPeriod";
DROP TRIGGER "Pregnancy_cycle_prediction_request" ON "Pregnancy";
DROP TRIGGER "CycleRecord_cycle_prediction_request" ON "CycleRecord";
DROP FUNCTION "femme_analysis_request"();
DROP TRIGGER "CyclePrediction_projection_guard" ON "CyclePrediction";
DROP FUNCTION "femme_cycle_prediction_projection_guard"();
ALTER TABLE "CyclePrediction" DROP CONSTRAINT "CyclePrediction_finding_system_only";
ALTER TABLE "CyclePrediction" DROP CONSTRAINT "CyclePrediction_findingId_fkey";
DROP INDEX "CyclePrediction_findingId_idx";
ALTER TABLE "CyclePrediction" DROP COLUMN "findingId";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206150000_cycle_prediction_projection';

COMMIT;
