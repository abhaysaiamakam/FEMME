-- M3.1 (plan §3, GOV-020, GOV-021, GOV-022): evidence-source registry and the
-- governed content model with its review metadata. Additive: four new tables,
-- no existing table changes, no patient data, nothing seeded.
--
-- The database enforces the review rules, so no code path can publish content
-- without them: a version past DRAFT carries a reviewer, approval, last-review
-- and next-review dates; the reviewer is not the author; APPROVED and
-- PUBLISHED versions cite at least one ACTIVE, assessed source; the reviewed
-- text (and its SHA-256) cannot change after DRAFT; a CLINICAL_CONCLUSION is
-- never published (M3.1 plan D2).
BEGIN;

-- CreateEnum
CREATE TYPE "ContentClass" AS ENUM ('GENERAL_EDUCATION', 'VALIDATED_CALCULATION', 'ANALYTICAL_OBSERVATION', 'CLINICAL_CONCLUSION');
CREATE TYPE "EvidenceSourceType" AS ENUM ('CLINICAL_GUIDELINE', 'GOVERNMENT_AUTHORITY', 'MEDICAL_ORGANISATION', 'PEER_REVIEWED_LITERATURE', 'OFFICIAL_MEDICINE_SAFETY', 'PROFESSIONAL_CONTRIBUTION');
CREATE TYPE "EvidenceSourceStatus" AS ENUM ('ACTIVE', 'RETIRED');
CREATE TYPE "EvidenceRating" AS ENUM ('HIGH', 'MODERATE', 'LOW', 'NOT_ASSESSED');
CREATE TYPE "ContentVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'RETIRED');

-- CreateTable
CREATE TABLE "EvidenceSource" (
    "id" TEXT NOT NULL,
    "type" "EvidenceSourceType" NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "publisher" VARCHAR(200) NOT NULL,
    "edition" VARCHAR(100),
    "reference" VARCHAR(500),
    "publicationYear" INTEGER NOT NULL,
    "publishedOn" DATE,
    "reliability" "EvidenceRating" NOT NULL DEFAULT 'NOT_ASSESSED',
    "relevance" "EvidenceRating" NOT NULL DEFAULT 'NOT_ASSESSED',
    "applicability" VARCHAR(2000),
    "assessedById" TEXT,
    "assessedAt" TIMESTAMP(3),
    "nextAssessmentDue" DATE,
    "status" "EvidenceSourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "retiredAt" TIMESTAMP(3),
    "retiredReason" VARCHAR(500),
    "retiredById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvidenceSource_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EvidenceSource_text_not_blank" CHECK (btrim("title") <> '' AND btrim("publisher") <> ''),
    CONSTRAINT "EvidenceSource_publication_year" CHECK ("publicationYear" BETWEEN 1800 AND 2200),
    -- GOV-021: once any rating is set, the whole assessment is recorded.
    CONSTRAINT "EvidenceSource_assessment_complete" CHECK (
      ("reliability" = 'NOT_ASSESSED' AND "relevance" = 'NOT_ASSESSED')
      OR ("reliability" <> 'NOT_ASSESSED' AND "relevance" <> 'NOT_ASSESSED'
          AND "applicability" IS NOT NULL AND btrim("applicability") <> ''
          AND "assessedById" IS NOT NULL AND "assessedAt" IS NOT NULL AND "nextAssessmentDue" IS NOT NULL)
    ),
    -- Retiring records when, by whom and why.
    CONSTRAINT "EvidenceSource_retired_complete" CHECK (
      ("status" = 'ACTIVE' AND "retiredAt" IS NULL AND "retiredReason" IS NULL AND "retiredById" IS NULL)
      OR ("status" = 'RETIRED' AND "retiredAt" IS NOT NULL AND "retiredById" IS NOT NULL
          AND "retiredReason" IS NOT NULL AND btrim("retiredReason") <> '')
    )
);

CREATE TABLE "ContentItem" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(96) NOT NULL,
    "contentClass" "ContentClass" NOT NULL,
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',
    "healthDomain" VARCHAR(48) NOT NULL,
    "specialty" VARCHAR(96) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContentItem_key_format" CHECK ("key" ~ '^[a-z][a-z0-9-]{0,95}$'),
    CONSTRAINT "ContentItem_language_format" CHECK ("language" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
    CONSTRAINT "ContentItem_domain_format" CHECK ("healthDomain" ~ '^[a-z][a-z0-9-]{0,47}$'),
    CONSTRAINT "ContentItem_specialty_format" CHECK ("specialty" ~ '^[a-z][a-z0-9-]{0,95}$')
);

CREATE TABLE "ContentVersion" (
    "id" TEXT NOT NULL,
    "contentItemId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "bodySha256" CHAR(64) NOT NULL,
    "status" "ContentVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "lastReviewedOn" DATE,
    "nextReviewDueOn" DATE,
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContentVersion_number_positive" CHECK ("number" >= 1),
    CONSTRAINT "ContentVersion_text_not_blank" CHECK (btrim("title") <> '' AND btrim("body") <> ''),
    -- The review applies to exactly this text.
    CONSTRAINT "ContentVersion_body_hash" CHECK ("bodySha256" = encode(sha256(convert_to("body", 'UTF8')), 'hex')),
    -- GOV-022: every review field before approval, publication or retirement.
    CONSTRAINT "ContentVersion_review_complete" CHECK (
      "status" IN ('DRAFT', 'IN_REVIEW')
      OR ("reviewerId" IS NOT NULL AND "approvedAt" IS NOT NULL AND "lastReviewedOn" IS NOT NULL AND "nextReviewDueOn" IS NOT NULL)
    ),
    CONSTRAINT "ContentVersion_published_has_date" CHECK ("status" <> 'PUBLISHED' OR "publishedAt" IS NOT NULL),
    CONSTRAINT "ContentVersion_unpublished_has_no_date" CHECK ("status" IN ('PUBLISHED', 'RETIRED') OR "publishedAt" IS NULL),
    CONSTRAINT "ContentVersion_retired_has_date" CHECK (("status" = 'RETIRED') = ("retiredAt" IS NOT NULL)),
    -- Four eyes: the reviewer is never the author.
    CONSTRAINT "ContentVersion_reviewer_not_author" CHECK ("reviewerId" IS NULL OR "reviewerId" <> "authorId"),
    CONSTRAINT "ContentVersion_review_dates_ordered" CHECK ("nextReviewDueOn" IS NULL OR "lastReviewedOn" IS NULL OR "nextReviewDueOn" >= "lastReviewedOn")
);

CREATE TABLE "ContentVersionEvidence" (
    "contentVersionId" TEXT NOT NULL,
    "evidenceSourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentVersionEvidence_pkey" PRIMARY KEY ("contentVersionId", "evidenceSourceId")
);

-- CreateIndex
CREATE INDEX "EvidenceSource_status_type_idx" ON "EvidenceSource"("status", "type");
CREATE UNIQUE INDEX "ContentItem_key_key" ON "ContentItem"("key");
CREATE INDEX "ContentVersion_status_idx" ON "ContentVersion"("status");
CREATE UNIQUE INDEX "ContentVersion_contentItemId_number_key" ON "ContentVersion"("contentItemId", "number");

-- AddForeignKey
ALTER TABLE "EvidenceSource" ADD CONSTRAINT "EvidenceSource_assessedById_fkey" FOREIGN KEY ("assessedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvidenceSource" ADD CONSTRAINT "EvidenceSource_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvidenceSource" ADD CONSTRAINT "EvidenceSource_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentItem" ADD CONSTRAINT "ContentItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "ContentItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersionEvidence" ADD CONSTRAINT "ContentVersionEvidence_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentVersionEvidence" ADD CONSTRAINT "ContentVersionEvidence_evidenceSourceId_fkey" FOREIGN KEY ("evidenceSourceId") REFERENCES "EvidenceSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules that look at other rows -------------------------------------------------

-- A new version starts as DRAFT.
CREATE FUNCTION "femme_content_version_insert"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'A content version starts as DRAFT (GOV-022)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentVersion_insert_guard" BEFORE INSERT ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_insert"();

-- The reviewed text is immutable after DRAFT; RETIRED is terminal; APPROVED
-- and PUBLISHED need a cited, ACTIVE, assessed source; a clinical conclusion
-- is never published (M3.1 plan D2).
CREATE FUNCTION "femme_content_version_update"() RETURNS trigger AS $$
DECLARE
  item_class "ContentClass";
BEGIN
  IF OLD."status" = 'RETIRED' THEN
    RAISE EXCEPTION 'A retired content version cannot change (GOV-022)';
  END IF;

  IF OLD."status" <> 'DRAFT' AND (
       NEW."contentItemId" <> OLD."contentItemId" OR NEW."number" <> OLD."number"
    OR NEW."title" <> OLD."title" OR NEW."body" <> OLD."body"
    OR NEW."bodySha256" <> OLD."bodySha256" OR NEW."authorId" <> OLD."authorId") THEN
    RAISE EXCEPTION 'The reviewed text of a content version cannot change after DRAFT (GOV-022)';
  END IF;

  IF NEW."status" IN ('APPROVED', 'PUBLISHED') AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "ContentVersionEvidence" cite
      JOIN "EvidenceSource" source ON source."id" = cite."evidenceSourceId"
      WHERE cite."contentVersionId" = NEW."id"
        AND source."status" = 'ACTIVE'
        AND source."reliability" <> 'NOT_ASSESSED'
        AND source."relevance" <> 'NOT_ASSESSED'
    ) THEN
      RAISE EXCEPTION 'An approved or published version needs a cited, active, assessed evidence source (GOV-022)';
    END IF;
  END IF;

  IF NEW."status" = 'PUBLISHED' THEN
    SELECT "contentClass" INTO item_class FROM "ContentItem" WHERE "id" = NEW."contentItemId";
    IF item_class = 'CLINICAL_CONCLUSION' THEN
      RAISE EXCEPTION 'A clinical conclusion is not published (M3.1 plan D2)';
    END IF;
  END IF;

  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentVersion_update_guard" BEFORE UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_update"();

-- Only a DRAFT can be deleted.
CREATE FUNCTION "femme_content_version_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only a DRAFT content version can be deleted (GOV-022)';
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentVersion_delete_guard" BEFORE DELETE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_delete"();

-- Citations change only while the version is a DRAFT, and only to ACTIVE
-- sources. A cascade from deleting the draft itself is allowed.
CREATE FUNCTION "femme_content_citation_guard"() RETURNS trigger AS $$
DECLARE
  version_status "ContentVersionStatus";
  source_status "EvidenceSourceStatus";
BEGIN
  SELECT "status" INTO version_status FROM "ContentVersion"
    WHERE "id" = COALESCE(NEW."contentVersionId", OLD."contentVersionId");
  IF version_status IS NOT NULL AND version_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Citations can change only while the version is a DRAFT (GOV-021)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT "status" INTO source_status FROM "EvidenceSource" WHERE "id" = NEW."evidenceSourceId";
    IF source_status IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'Only an ACTIVE evidence source can be cited (GOV-021)';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentVersionEvidence_guard" BEFORE INSERT OR DELETE ON "ContentVersionEvidence"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_citation_guard"();

COMMIT;
