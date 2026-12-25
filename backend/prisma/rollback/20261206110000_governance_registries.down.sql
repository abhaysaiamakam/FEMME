-- Rollback of M3.1 migration 20261206110000_governance_registries.
-- Refuses, changing nothing, once any evidence source or content row exists:
-- governed records are never dropped silently. Otherwise drops the four
-- tables, their functions and enums.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "EvidenceSource")
     OR EXISTS (SELECT 1 FROM "ContentItem")
     OR EXISTS (SELECT 1 FROM "ContentVersion")
     OR EXISTS (SELECT 1 FROM "ContentVersionEvidence") THEN
    RAISE EXCEPTION 'Rollback refused: governance registry rows exist (M3.1 plan §6)';
  END IF;
END $$;

DROP TABLE "ContentVersionEvidence";
DROP TABLE "ContentVersion";
DROP TABLE "ContentItem";
DROP TABLE "EvidenceSource";
DROP FUNCTION "femme_content_citation_guard"();
DROP FUNCTION "femme_content_version_delete"();
DROP FUNCTION "femme_content_version_update"();
DROP FUNCTION "femme_content_version_insert"();
DROP TYPE "ContentVersionStatus";
DROP TYPE "EvidenceRating";
DROP TYPE "EvidenceSourceStatus";
DROP TYPE "EvidenceSourceType";
DROP TYPE "ContentClass";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206110000_governance_registries';

COMMIT;
