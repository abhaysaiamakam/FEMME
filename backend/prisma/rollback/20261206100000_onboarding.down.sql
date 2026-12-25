-- Rollback of M1.6 migration 20261206100000_onboarding (plan §7).
-- Refuses, changing nothing, while any onboarding row exists: her choices are
-- never dropped silently. Otherwise drops the four tables and their enums.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "OnboardingState")
     OR EXISTS (SELECT 1 FROM "JourneySelection")
     OR EXISTS (SELECT 1 FROM "ModuleSelection")
     OR EXISTS (SELECT 1 FROM "OnboardingStepControl") THEN
    RAISE EXCEPTION 'Rollback refused: onboarding choices exist (M1.6 plan §7)';
  END IF;
END $$;

DROP TABLE "OnboardingStepControl";
DROP TABLE "ModuleSelection";
DROP TABLE "JourneySelection";
DROP TABLE "OnboardingState";
DROP TYPE "OnboardingStepControlKind";
DROP TYPE "ModuleSelectionState";
DROP TYPE "JourneySelectionState";
DROP TYPE "OnboardingStatus";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206100000_onboarding';

COMMIT;
