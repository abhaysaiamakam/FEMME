-- M3.2 stage A: content review records, evidence-source history, rule citations and publication rules
-- (plan D3, D8, D9, D15; GOV-011, GOV-035; R-34, R-35). Additive. Rollback: prisma/rollback.
BEGIN;

CREATE TYPE "ContentReviewDecision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'COMMENT');

-- How many times this version has been sent for review. The database counts; a reviewer says which round they read.
ALTER TABLE "ContentVersion" ADD COLUMN "reviewRound" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ContentReview" (
    "id" TEXT NOT NULL,
    "contentVersionId" TEXT NOT NULL,
    "reviewRound" INTEGER NOT NULL DEFAULT 0,
    "reviewerId" TEXT NOT NULL,
    "decision" "ContentReviewDecision" NOT NULL,
    "bodySha256" CHAR(64) NOT NULL DEFAULT '',
    "comment" VARCHAR(2000),
    "checklistVersion" VARCHAR(32) NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentReview_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContentReview_comment_required" CHECK (
      ("decision" = 'APPROVED' OR "comment" IS NOT NULL) AND ("comment" IS NULL OR btrim("comment") <> '')),
    CONSTRAINT "ContentReview_checklist_named" CHECK (btrim("checklistVersion") <> '')
);

CREATE INDEX "ContentReview_contentVersionId_createdAt_idx" ON "ContentReview"("contentVersionId", "createdAt");
CREATE UNIQUE INDEX "ContentReview_one_approval" ON "ContentReview"("contentVersionId") WHERE "decision" = 'APPROVED';
-- D8: at most one version of an item is published.
CREATE UNIQUE INDEX "ContentVersion_one_published" ON "ContentVersion"("contentItemId") WHERE "status" = 'PUBLISHED';

ALTER TABLE "ContentReview" ADD CONSTRAINT "ContentReview_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentReview" ADD CONSTRAINT "ContentReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ContentVersionRule" (
    "contentVersionId" TEXT NOT NULL,
    "ruleVersionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentVersionRule_pkey" PRIMARY KEY ("contentVersionId", "ruleVersionId")
);
ALTER TABLE "ContentVersionRule" ADD CONSTRAINT "ContentVersionRule_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentVersionRule" ADD CONSTRAINT "ContentVersionRule_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "EvidenceSourceRevision" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "evidenceSourceId" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceSourceRevision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EvidenceSourceRevision_evidenceSourceId_changedAt_idx" ON "EvidenceSourceRevision"("evidenceSourceId", "changedAt");
ALTER TABLE "EvidenceSourceRevision" ADD CONSTRAINT "EvidenceSourceRevision_evidenceSourceId_fkey" FOREIGN KEY ("evidenceSourceId") REFERENCES "EvidenceSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- R-35, D9: what a source said before each change.
CREATE FUNCTION "femme_evidence_source_history"() RETURNS trigger AS $$
BEGIN
  IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    INSERT INTO "EvidenceSourceRevision" ("evidenceSourceId", "previous") VALUES (OLD."id", to_jsonb(OLD));
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "EvidenceSource_history" AFTER UPDATE ON "EvidenceSource"
  FOR EACH ROW EXECUTE FUNCTION "femme_evidence_source_history"();

-- Review records and source history are append-only. They go only with the thing they belong to (a draft, or an uncited source).
CREATE FUNCTION "femme_content_record_append_only"() RETURNS trigger AS $$
DECLARE
  parent_exists boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'ContentReview' THEN
      SELECT EXISTS (SELECT 1 FROM "ContentVersion" WHERE "id" = OLD."contentVersionId") INTO parent_exists;
    ELSE
      SELECT EXISTS (SELECT 1 FROM "EvidenceSource" WHERE "id" = OLD."evidenceSourceId") INTO parent_exists;
    END IF;
    IF NOT parent_exists THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Review records and source history are append-only (M3.2)';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentReview_append_only" BEFORE UPDATE OR DELETE ON "ContentReview"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_record_append_only"();
CREATE TRIGGER "EvidenceSourceRevision_append_only" BEFORE UPDATE OR DELETE ON "EvidenceSourceRevision"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_record_append_only"();

-- D3, R-34: only an active clinical reviewer writes a review record; a decision is on a version in review and never by its
-- author. The round, the text's hash, the time and the snapshot of the cited sources are written by the database.
CREATE FUNCTION "femme_content_review_insert"() RETURNS trigger AS $$
DECLARE
  version "ContentVersion"%ROWTYPE;
BEGIN
  SELECT * INTO version FROM "ContentVersion" WHERE "id" = NEW."contentVersionId" FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses it
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "StaffAccount" account JOIN "StaffRoleAssignment" role ON role."staffId" = account."id"
    WHERE account."id" = NEW."reviewerId" AND account."status" = 'ACTIVE'
      AND role."role" = 'CLINICAL_REVIEWER' AND role."revokedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'A review record needs an active clinical reviewer (R-34)';
  END IF;
  IF NEW."decision" <> 'COMMENT' THEN
    IF version."status" <> 'IN_REVIEW' THEN
      RAISE EXCEPTION 'A review decision needs a version in review (GOV-011)';
    END IF;
    IF version."authorId" = NEW."reviewerId" THEN
      RAISE EXCEPTION 'The author cannot decide the review of their own text (GOV-022)';
    END IF;
  END IF;
  NEW."reviewRound" := version."reviewRound";
  NEW."bodySha256" := version."bodySha256";
  NEW."createdAt" := CURRENT_TIMESTAMP;
  NEW."sources" := COALESCE((
    SELECT jsonb_agg(to_jsonb(source) ORDER BY source."id")
    FROM "ContentVersionEvidence" cite JOIN "EvidenceSource" source ON source."id" = cite."evidenceSourceId"
    WHERE cite."contentVersionId" = NEW."contentVersionId"), '[]'::jsonb);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentReview_insert_guard" BEFORE INSERT ON "ContentReview"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_review_insert"();

-- GOV-011: no approval record without its approval, and no approval or publication without its record. Both are checked
-- at commit, so the older rules still refuse what they refused, for their own reasons.
CREATE FUNCTION "femme_content_review_matched"() RETURNS trigger AS $$
BEGIN
  IF NEW."decision" = 'APPROVED' AND EXISTS (
    SELECT 1 FROM "ContentVersion" WHERE "id" = NEW."contentVersionId"
      AND ("status" IN ('DRAFT', 'IN_REVIEW') OR "reviewerId" IS DISTINCT FROM NEW."reviewerId")
  ) THEN
    RAISE EXCEPTION 'An approving review record is written only with the approval itself (GOV-011)';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "ContentReview_matches_version" AFTER INSERT ON "ContentReview"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "femme_content_review_matched"();

CREATE FUNCTION "femme_content_version_reviewed"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NEW."status" IN ('APPROVED', 'PUBLISHED') AND NOT EXISTS (
    SELECT 1 FROM "ContentReview" review
    WHERE review."contentVersionId" = NEW."id" AND review."decision" = 'APPROVED'
      AND review."reviewerId" = NEW."reviewerId" AND review."reviewRound" = NEW."reviewRound"
      AND review."bodySha256" = NEW."bodySha256"
  ) AND EXISTS (SELECT 1 FROM "ContentVersion" WHERE "id" = NEW."id") THEN
    RAISE EXCEPTION 'Approval and publication need an approving review record (GOV-011)';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "ContentVersion_has_review" AFTER UPDATE ON "ContentVersion"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "femme_content_version_reviewed"();

CREATE FUNCTION "femme_content_version_round"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."reviewRound" := 0;
  ELSIF OLD."status" = 'DRAFT' AND NEW."status" = 'IN_REVIEW' THEN
    NEW."reviewRound" := OLD."reviewRound" + 1;
  ELSE
    NEW."reviewRound" := OLD."reviewRound";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentVersion_round" BEFORE INSERT OR UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_round"();

-- Who approved does not change afterwards (when is on the append-only review record). Clearing it is left to the older
-- completeness rule. Named to run after the older update rules.
CREATE FUNCTION "femme_content_version_stamp"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" IN ('APPROVED', 'PUBLISHED') AND NEW."reviewerId" IS NOT NULL AND NEW."reviewerId" IS DISTINCT FROM OLD."reviewerId" THEN
    RAISE EXCEPTION 'The approval of a version cannot be rewritten (GOV-011)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentVersion_zz_stamp_guard" BEFORE UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_stamp"();

-- GOV-035: a draft cites approved rule versions; the citations freeze with the text.
CREATE FUNCTION "femme_content_rule_citation_guard"() RETURNS trigger AS $$
DECLARE
  version_status "ContentVersionStatus";
BEGIN
  SELECT "status" INTO version_status FROM "ContentVersion"
    WHERE "id" = COALESCE(NEW."contentVersionId", OLD."contentVersionId");
  IF version_status IS NOT NULL AND version_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Rule citations can change only while the version is a DRAFT (GOV-035)';
  END IF;
  IF TG_OP <> 'DELETE' AND NOT EXISTS (SELECT 1 FROM "RuleVersion" WHERE "id" = NEW."ruleVersionId" AND "status" = 'APPROVED') THEN
    RAISE EXCEPTION 'Only an APPROVED rule version can be cited (GOV-035)';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentVersionRule_guard" BEFORE INSERT OR UPDATE OR DELETE ON "ContentVersionRule"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_rule_citation_guard"();

COMMIT;
