-- Rollback of M3.2 migration 20261208170000_content_publication.
-- Refuses, changing nothing, once any version records who published or retired it.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ContentVersion" WHERE "publishedById" IS NOT NULL OR "retiredById" IS NOT NULL OR "retiredReason" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: publication or retirement records exist (M3.2 plan)';
  END IF;
END $$;

DROP TRIGGER "ContentVersion_publication" ON "ContentVersion";
DROP TRIGGER "ContentVersion_zz_publisher_guard" ON "ContentVersion";
DROP FUNCTION "femme_content_version_publication"();
DROP FUNCTION "femme_content_version_publisher"();
ALTER TABLE "ContentVersion" DROP CONSTRAINT "ContentVersion_publisher_not_author";
ALTER TABLE "ContentVersion" DROP COLUMN "publishedById", DROP COLUMN "retiredById", DROP COLUMN "retiredReason";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208170000_content_publication';

COMMIT;
