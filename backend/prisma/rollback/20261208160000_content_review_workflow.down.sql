-- Rollback of M3.2 migration 20261208160000_content_review_workflow.
-- Refuses, changing nothing, once any review record, rule citation or source history exists.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ContentReview")
     OR EXISTS (SELECT 1 FROM "ContentVersionRule")
     OR EXISTS (SELECT 1 FROM "EvidenceSourceRevision") THEN
    RAISE EXCEPTION 'Rollback refused: content review, rule citation or source history rows exist (M3.2 plan)';
  END IF;
END $$;

DROP TRIGGER "ContentVersion_has_review" ON "ContentVersion";
DROP TRIGGER "ContentVersion_round" ON "ContentVersion";
DROP TRIGGER "ContentVersion_zz_stamp_guard" ON "ContentVersion";
DROP TRIGGER "EvidenceSource_history" ON "EvidenceSource";
DROP TABLE "ContentReview";
DROP TABLE "ContentVersionRule";
DROP TABLE "EvidenceSourceRevision";
DROP FUNCTION "femme_content_review_insert"();
DROP FUNCTION "femme_content_review_matched"();
DROP FUNCTION "femme_content_version_reviewed"();
DROP FUNCTION "femme_content_version_round"();
DROP FUNCTION "femme_content_version_stamp"();
DROP FUNCTION "femme_content_rule_citation_guard"();
DROP FUNCTION "femme_content_record_append_only"();
DROP FUNCTION "femme_evidence_source_history"();
DROP INDEX "ContentVersion_one_published";
ALTER TABLE "ContentVersion" DROP COLUMN "reviewRound";
DROP TYPE "ContentReviewDecision";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208160000_content_review_workflow';

COMMIT;
