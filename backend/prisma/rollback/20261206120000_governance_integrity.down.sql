-- Rollback of M3.1 migration 20261206120000_governance_integrity.
-- Drops only the three rules it added. No data is touched, so it never refuses.
BEGIN;

DROP TRIGGER "ContentItem_freeze_guard" ON "ContentItem";
DROP FUNCTION "femme_content_item_freeze"();
ALTER TABLE "ContentVersion" DROP CONSTRAINT "ContentVersion_approval_stamp_only_when_approved";
DROP TRIGGER "ContentVersion_transition_guard" ON "ContentVersion";
DROP FUNCTION "femme_content_version_transition"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206120000_governance_integrity';

COMMIT;
