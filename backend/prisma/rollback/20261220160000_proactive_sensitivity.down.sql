-- Rollback of 20261220160000_proactive_sensitivity: drops the column that records which sensitivities an item carries.
BEGIN;
ALTER TABLE "ProactiveObservation" DROP CONSTRAINT "ProactiveObservation_sensitivity_known";
ALTER TABLE "ProactiveObservation" DROP COLUMN "sensitivity";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220160000_proactive_sensitivity';
COMMIT;
