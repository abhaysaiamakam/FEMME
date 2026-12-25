-- M3.3 rule and relationship registry (GOV-030, GOV-034, CXI-040, CXI-045).
-- Additive: new enums, tables, functions and triggers; no existing object changes.
-- The registry is created empty and nothing is seeded (plan D10). Every review
-- rule below ships in this first migration (lessons of the M3.1 audit, F1 to F3).
BEGIN;

-- CreateEnum
CREATE TYPE "RuleKind" AS ENUM ('THRESHOLD', 'CALCULATION_METHOD', 'RELATIONSHIP', 'SAFETY_RULE');

-- CreateEnum
CREATE TYPE "RuleVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "RuleUsageConsumerType" AS ENUM ('MODULE_DECLARATION', 'CONTENT_VERSION', 'FINDING');

-- CreateTable
CREATE TABLE "RuleDefinition" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(96) NOT NULL,
    "kind" "RuleKind" NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleVersion" (
    "id" TEXT NOT NULL,
    "ruleDefinitionId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "RuleVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "healthDomains" TEXT[],
    "analyticalPurpose" VARCHAR(1000) NOT NULL,
    "requiredInputs" TEXT[],
    "method" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "limitations" TEXT NOT NULL,
    "parameters" JSONB NOT NULL DEFAULT '{}',
    "definitionSha256" CHAR(64) NOT NULL DEFAULT repeat('0'::text, 64),
    "authorId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "effectiveFrom" TIMESTAMP(3),
    "lastReviewedOn" DATE,
    "nextReviewDueOn" DATE,
    "retiredAt" TIMESTAMP(3),
    "retiredReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RuleVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleVersionEvidence" (
    "ruleVersionId" TEXT NOT NULL,
    "evidenceSourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleVersionEvidence_pkey" PRIMARY KEY ("ruleVersionId","evidenceSourceId")
);

-- CreateTable
CREATE TABLE "RuleUsage" (
    "id" TEXT NOT NULL,
    "ruleVersionId" TEXT NOT NULL,
    "consumerType" "RuleUsageConsumerType" NOT NULL,
    "consumerRef" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RuleDefinition_key_key" ON "RuleDefinition"("key");

-- CreateIndex
CREATE INDEX "RuleVersion_status_idx" ON "RuleVersion"("status");

-- CreateIndex
CREATE UNIQUE INDEX "RuleVersion_ruleDefinitionId_number_key" ON "RuleVersion"("ruleDefinitionId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "RuleUsage_ruleVersionId_consumerType_consumerRef_key" ON "RuleUsage"("ruleVersionId", "consumerType", "consumerRef");

-- AddForeignKey
ALTER TABLE "RuleDefinition" ADD CONSTRAINT "RuleDefinition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleVersion" ADD CONSTRAINT "RuleVersion_ruleDefinitionId_fkey" FOREIGN KEY ("ruleDefinitionId") REFERENCES "RuleDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleVersion" ADD CONSTRAINT "RuleVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleVersion" ADD CONSTRAINT "RuleVersion_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleVersionEvidence" ADD CONSTRAINT "RuleVersionEvidence_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleVersionEvidence" ADD CONSTRAINT "RuleVersionEvidence_evidenceSourceId_fkey" FOREIGN KEY ("evidenceSourceId") REFERENCES "EvidenceSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleUsage" ADD CONSTRAINT "RuleUsage_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Constraints ----------------------------------------------------------------

ALTER TABLE "RuleDefinition" ADD CONSTRAINT "RuleDefinition_key_format" CHECK ("key" ~ '^[a-z][a-z0-9-]{0,95}$');

ALTER TABLE "RuleVersion"
  ADD CONSTRAINT "RuleVersion_number_positive" CHECK ("number" >= 1),
  -- CXI-045: every relationship field is present, non-blank and format-checked.
  -- Prisma creates list columns as nullable, so the checks reject NULL explicitly.
  ADD CONSTRAINT "RuleVersion_domains_valid" CHECK (
    "healthDomains" IS NOT NULL AND cardinality("healthDomains") >= 1
    AND array_to_string("healthDomains", ',') ~ '^[a-z][a-z0-9-]{0,47}(,[a-z][a-z0-9-]{0,47})*$'),
  ADD CONSTRAINT "RuleVersion_inputs_valid" CHECK (
    "requiredInputs" IS NOT NULL AND cardinality("requiredInputs") >= 1
    AND array_to_string("requiredInputs", ',') ~ '^[a-z][a-z0-9_.-]{0,95}(,[a-z][a-z0-9_.-]{0,95})*$'),
  ADD CONSTRAINT "RuleVersion_text_not_blank" CHECK (
    btrim("analyticalPurpose") <> '' AND btrim("method") <> '' AND btrim("rationale") <> '' AND btrim("limitations") <> ''),
  ADD CONSTRAINT "RuleVersion_text_length" CHECK (
    char_length("method") <= 5000 AND char_length("rationale") <= 5000 AND char_length("limitations") <= 5000),
  -- Opaque and size-limited until M3.4 defines per-kind schemas (plan D3).
  ADD CONSTRAINT "RuleVersion_parameters_valid" CHECK (jsonb_typeof("parameters") = 'object' AND octet_length("parameters"::text) <= 16384),
  ADD CONSTRAINT "RuleVersion_hash_format" CHECK ("definitionSha256" ~ '^[0-9a-f]{64}$'),
  -- GOV-030: every review field before approval or retirement.
  ADD CONSTRAINT "RuleVersion_review_complete" CHECK (
    "status" IN ('DRAFT', 'IN_REVIEW')
    OR ("reviewerId" IS NOT NULL AND "approvedAt" IS NOT NULL AND "effectiveFrom" IS NOT NULL
        AND "lastReviewedOn" IS NOT NULL AND "nextReviewDueOn" IS NOT NULL)),
  -- An approval stamp exists only once the version is approved (no stale approval after "changes requested").
  ADD CONSTRAINT "RuleVersion_approval_stamp_only_when_approved" CHECK (
    "status" IN ('APPROVED', 'RETIRED')
    OR ("approvedAt" IS NULL AND "effectiveFrom" IS NULL AND "lastReviewedOn" IS NULL AND "nextReviewDueOn" IS NULL)),
  ADD CONSTRAINT "RuleVersion_retired_complete" CHECK (
    ("status" = 'RETIRED') = ("retiredAt" IS NOT NULL)
    AND ("status" <> 'RETIRED' OR ("retiredReason" IS NOT NULL AND btrim("retiredReason") <> ''))
    AND ("status" = 'RETIRED' OR "retiredReason" IS NULL)),
  -- Four eyes: the reviewer is never the author.
  ADD CONSTRAINT "RuleVersion_reviewer_not_author" CHECK ("reviewerId" IS NULL OR "reviewerId" <> "authorId"),
  ADD CONSTRAINT "RuleVersion_review_dates_ordered" CHECK (
    "nextReviewDueOn" IS NULL OR "lastReviewedOn" IS NULL OR "nextReviewDueOn" >= "lastReviewedOn");

ALTER TABLE "RuleUsage" ADD CONSTRAINT "RuleUsage_ref_not_blank" CHECK (btrim("consumerRef") <> '');

-- Rules that look at other rows -------------------------------------------------

-- The definition hash is computed by the database from the whole definition and
-- is never accepted from a client (plan D6). It binds the kind.
CREATE FUNCTION "femme_rule_version_hash"() RETURNS trigger AS $$
BEGIN
  NEW."definitionSha256" := encode(sha256(convert_to(jsonb_build_object(
    'kind', (SELECT "kind"::text FROM "RuleDefinition" WHERE "id" = NEW."ruleDefinitionId"),
    'healthDomains', to_jsonb(NEW."healthDomains"),
    'analyticalPurpose', NEW."analyticalPurpose",
    'requiredInputs', to_jsonb(NEW."requiredInputs"),
    'method', NEW."method",
    'rationale', NEW."rationale",
    'limitations', NEW."limitations",
    'parameters', NEW."parameters")::text, 'UTF8')), 'hex');
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersion_a_hash" BEFORE INSERT OR UPDATE ON "RuleVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_version_hash"();

-- A new version starts as DRAFT.
CREATE FUNCTION "femme_rule_version_insert"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'A rule version starts as DRAFT (GOV-030)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersion_b_insert" BEFORE INSERT ON "RuleVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_version_insert"();

-- Status only moves forward; the one way back is IN_REVIEW to DRAFT (changes requested).
CREATE FUNCTION "femme_rule_version_transition"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'DRAFT'     AND NEW."status" = 'IN_REVIEW')
    OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('DRAFT', 'APPROVED'))
    OR (OLD."status" = 'APPROVED'  AND NEW."status" = 'RETIRED')
  ) THEN
    RAISE EXCEPTION 'This rule version status change is not allowed (GOV-030)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersion_b_transition" BEFORE UPDATE ON "RuleVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_version_transition"();

-- RETIRED is terminal; the definition is immutable after DRAFT; APPROVED needs a
-- cited, ACTIVE, assessed evidence source.
CREATE FUNCTION "femme_rule_version_update"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'RETIRED' THEN
    RAISE EXCEPTION 'A retired rule version cannot change (GOV-030)';
  END IF;

  IF OLD."status" <> 'DRAFT' AND (
       NEW."ruleDefinitionId" <> OLD."ruleDefinitionId" OR NEW."number" <> OLD."number" OR NEW."authorId" <> OLD."authorId"
    OR NEW."healthDomains" IS DISTINCT FROM OLD."healthDomains" OR NEW."requiredInputs" IS DISTINCT FROM OLD."requiredInputs"
    OR NEW."analyticalPurpose" <> OLD."analyticalPurpose" OR NEW."method" <> OLD."method"
    OR NEW."rationale" <> OLD."rationale" OR NEW."limitations" <> OLD."limitations"
    OR NEW."parameters" IS DISTINCT FROM OLD."parameters" OR NEW."definitionSha256" <> OLD."definitionSha256") THEN
    RAISE EXCEPTION 'The reviewed definition of a rule version cannot change after DRAFT (GOV-030)';
  END IF;

  IF NEW."status" = 'APPROVED' AND OLD."status" IS DISTINCT FROM NEW."status" THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "RuleVersionEvidence" cite
      JOIN "EvidenceSource" source ON source."id" = cite."evidenceSourceId"
      WHERE cite."ruleVersionId" = NEW."id"
        AND source."status" = 'ACTIVE'
        AND source."reliability" <> 'NOT_ASSESSED'
        AND source."relevance" <> 'NOT_ASSESSED'
    ) THEN
      RAISE EXCEPTION 'An approved rule version needs a cited, active, assessed evidence source (GOV-030)';
    END IF;
  END IF;

  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersion_c_update" BEFORE UPDATE ON "RuleVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_version_update"();

-- Only a DRAFT can be deleted.
CREATE FUNCTION "femme_rule_version_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only a DRAFT rule version can be deleted (GOV-030)';
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersion_delete_guard" BEFORE DELETE ON "RuleVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_version_delete"();

-- Citations change only while the version is a DRAFT, and only to ACTIVE sources.
-- A cascade from deleting the draft itself is allowed.
CREATE FUNCTION "femme_rule_citation_guard"() RETURNS trigger AS $$
DECLARE
  version_status "RuleVersionStatus";
  source_status "EvidenceSourceStatus";
BEGIN
  SELECT "status" INTO version_status FROM "RuleVersion"
    WHERE "id" = COALESCE(NEW."ruleVersionId", OLD."ruleVersionId");
  IF version_status IS NOT NULL AND version_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Citations can change only while the rule version is a DRAFT (GOV-030)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT "status" INTO source_status FROM "EvidenceSource" WHERE "id" = NEW."evidenceSourceId";
    IF source_status IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'Only an ACTIVE evidence source can be cited by a rule version (GOV-030)';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleVersionEvidence_guard" BEFORE INSERT OR DELETE ON "RuleVersionEvidence"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_citation_guard"();

-- The rule's identity is frozen once any of its versions is past DRAFT.
CREATE FUNCTION "femme_rule_definition_freeze"() RETURNS trigger AS $$
BEGIN
  IF (NEW."key" IS DISTINCT FROM OLD."key" OR NEW."kind" IS DISTINCT FROM OLD."kind")
     AND EXISTS (SELECT 1 FROM "RuleVersion" WHERE "ruleDefinitionId" = OLD."id" AND "status" <> 'DRAFT') THEN
    RAISE EXCEPTION 'A rule definition cannot change once a version is past DRAFT (GOV-030)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleDefinition_freeze_guard" BEFORE UPDATE ON "RuleDefinition"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_definition_freeze"();

-- The usage index is append-only, and only approved or retired versions can be used.
CREATE FUNCTION "femme_rule_usage_guard"() RETURNS trigger AS $$
DECLARE
  version_status "RuleVersionStatus";
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'Rule usage records are append-only (GOV-034)';
  END IF;
  SELECT "status" INTO version_status FROM "RuleVersion" WHERE "id" = NEW."ruleVersionId";
  IF version_status IS NULL OR version_status NOT IN ('APPROVED', 'RETIRED') THEN
    RAISE EXCEPTION 'Only an approved or retired rule version can be used (GOV-034)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "RuleUsage_guard" BEFORE INSERT OR UPDATE OR DELETE ON "RuleUsage"
  FOR EACH ROW EXECUTE FUNCTION "femme_rule_usage_guard"();

COMMIT;
