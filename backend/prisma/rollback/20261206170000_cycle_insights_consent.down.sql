-- Rollback of 20261206170000_cycle_insights_consent: removes the placeholder policy, only while nobody has decided on it.
BEGIN;
DELETE FROM "ConsentPolicy"
 WHERE "purposeKey" = 'CYCLE_INSIGHTS' AND "version" = '0.1-placeholder' AND "status" = 'DRAFT'
   AND NOT EXISTS (SELECT 1 FROM "HealthConsent" WHERE "purposeKey" = 'CYCLE_INSIGHTS');
COMMIT;
