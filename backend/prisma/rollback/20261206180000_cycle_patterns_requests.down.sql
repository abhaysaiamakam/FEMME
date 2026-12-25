-- Rollback of 20261206180000_cycle_patterns_requests: removes the triggers and their function; nothing else changes.
BEGIN;
DROP TRIGGER IF EXISTS "CycleRecord_cycle_patterns_request" ON "CycleRecord";
DROP TRIGGER IF EXISTS "ReproductiveObservation_cycle_patterns_request" ON "ReproductiveObservation";
DROP TRIGGER IF EXISTS "Pregnancy_cycle_patterns_request" ON "Pregnancy";
DROP TRIGGER IF EXISTS "HealthConsent_cycle_patterns_request" ON "HealthConsent";
DROP FUNCTION IF EXISTS "femme_analysis_request_consented"();
COMMIT;
