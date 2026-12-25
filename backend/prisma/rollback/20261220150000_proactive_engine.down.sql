-- Rollback of 20261220150000_proactive_engine (M14.4 stage A): removes the observations, her per-kind counts, the engine's decisions and runs.
-- Her records, her preferences and her notifications are not touched.
BEGIN;
DROP TABLE "ProactiveRun";
DROP TABLE "ProactiveDecision";
DROP TABLE "ProactiveKindStat";
DROP TABLE "ProactiveObservation";
DROP TYPE "ProactiveStatus";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220150000_proactive_engine';
COMMIT;
