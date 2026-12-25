-- Rollback of 20261220110000_personalisation_store (M14.1): removes the four tables and four types, and the placeholder policy
-- while nobody has decided on it. Her preferences and counts are removed with their tables.
BEGIN;
DELETE FROM "ConsentPolicy"
 WHERE "purposeKey" = 'PERSONALISATION' AND "version" = '0.1-placeholder' AND "status" = 'DRAFT'
   AND NOT EXISTS (SELECT 1 FROM "HealthConsent" WHERE "purposeKey" = 'PERSONALISATION');
DROP TABLE "PersonalisationControl";
DROP TABLE "EngagementDay";
DROP TABLE "PreferenceChange";
DROP TABLE "PreferenceEntry";
DROP TYPE "EngagementKind";
DROP TYPE "PreferenceChangeKind";
DROP TYPE "PreferenceStatus";
DROP TYPE "PreferenceOrigin";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220110000_personalisation_store';
COMMIT;
