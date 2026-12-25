-- Rollback of 20261220230000_lifestyle_insights_consent (H1, ADR-117): removes the placeholder policy for looking for links between her
-- sleep, activity and wellbeing records and her other records, while nobody has decided on it. Additive migration: no table or type changes.
BEGIN;
DELETE FROM "ConsentPolicy"
 WHERE "purposeKey" = 'LIFESTYLE_INSIGHTS' AND "version" = '0.1-placeholder' AND "status" = 'DRAFT'
   AND NOT EXISTS (SELECT 1 FROM "HealthConsent" WHERE "purposeKey" = 'LIFESTYLE_INSIGHTS');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220230000_lifestyle_insights_consent';
COMMIT;
