-- Rollback of 20261220100000_ai_voice_input_policy (S1): removes the placeholder policy, only while nobody has decided on it.
BEGIN;
DELETE FROM "ConsentPolicy"
 WHERE "purposeKey" = 'AI_VOICE_INPUT' AND "version" = '0.1-placeholder' AND "status" = 'DRAFT'
   AND NOT EXISTS (SELECT 1 FROM "HealthConsent" WHERE "purposeKey" = 'AI_VOICE_INPUT');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220100000_ai_voice_input_policy';
COMMIT;
