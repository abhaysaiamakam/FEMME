-- Rollback of 20261220140000_personalisation_evaluation (M14.3): removes her feedback, the outcomes and the daily aggregates.
-- The changes to her preferences and her use counts are not touched.
BEGIN;
DROP TABLE "PersonalisationMetricDay";
DROP TABLE "AdaptationOutcome";
DROP TABLE "AdaptationFeedback";
DROP TYPE "AdaptationVerdict";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220140000_personalisation_evaluation';
COMMIT;
