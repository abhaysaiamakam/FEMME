-- Rollback of 20261214050000_condition_mentions_consent: removes the placeholder policy, only while nobody has decided on it.
BEGIN;
DELETE FROM "ConsentPolicy"
 WHERE "purposeKey" = 'CONDITION_MENTIONS' AND "version" = '0.1-placeholder' AND "status" = 'DRAFT'
   AND NOT EXISTS (SELECT 1 FROM "HealthConsent" WHERE "purposeKey" = 'CONDITION_MENTIONS');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214050000_condition_mentions_consent';
COMMIT;
