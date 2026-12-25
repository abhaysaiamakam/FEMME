-- Rollback of 20261208180000_content_publication_order: removes the rule; no data is touched.
BEGIN;
DROP TRIGGER "ContentVersion_zz_publication_order" ON "ContentVersion";
DROP FUNCTION "femme_content_publication_order"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208180000_content_publication_order';
COMMIT;
