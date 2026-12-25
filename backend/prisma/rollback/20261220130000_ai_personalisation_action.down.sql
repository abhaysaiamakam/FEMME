-- Rollback of 20261220130000_ai_personalisation_action (M14.5): removes the drafts and tokens of the new kind.
-- PostgreSQL cannot drop a value from an enum that columns, a check constraint and a unique index use, so the value itself stays in the
-- type, unused; the migration adds it with IF NOT EXISTS so that applying it again works.
BEGIN;
DELETE FROM "AiActionToken" WHERE "actionKind" = 'PERSONALISATION_PREFERENCE';
DELETE FROM "AiRecordDraft" WHERE "kind" = 'PERSONALISATION_PREFERENCE';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220130000_ai_personalisation_action';
COMMIT;
