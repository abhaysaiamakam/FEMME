-- M1.3 Consent bootstrap & consent centre (ADR-033, ADR-035).
-- 1. Legal-review attestation, legacy marker and content hash on policies;
--    content immutable once a policy leaves DRAFT; review attestation only
--    at creation and immutable afterwards.
-- 2. Seeds one DRAFT placeholder policy (NOT LEGALLY REVIEWED) per registered
--    consent purpose (src/modules/consent/consent-purposes.ts). Nothing is
--    activated here: activation is an audited administrative action.
-- 3. TD-12 backfill without changing any access decision: consent decisions
--    without a policy are linked to a RETIRED legacy policy; decisions and
--    shares without a purpose get reserved LEGACY_ keys that never match a
--    real purpose. Original values are kept in "legacyBackfill".
-- 4. NOT NULL for HealthConsent.policyId / purposeKey and
--    SharePermission.purposeKey, CHECK constraints, and an append-only
--    guard on consent decisions.
-- Rollback: prisma/rollback/20261205130100_consent_policy_governance.down.sql
--
-- Prisma Migrate does not wrap a migration in a transaction; this one is
-- wrapped explicitly so that a failure part-way leaves nothing applied
-- (verified by test/consent-legacy-backfill.e2e-spec.ts).

BEGIN;

-- CreateEnum
CREATE TYPE "ConsentPolicyReviewStatus" AS ENUM ('NOT_LEGALLY_REVIEWED', 'LEGALLY_REVIEWED');

-- AlterTable
ALTER TABLE "ConsentPolicy"
  ADD COLUMN "reviewStatus" "ConsentPolicyReviewStatus" NOT NULL DEFAULT 'NOT_LEGALLY_REVIEWED',
  ADD COLUMN "reviewApprovedBy" TEXT,
  ADD COLUMN "reviewApprovedAt" TIMESTAMP(3),
  ADD COLUMN "reviewReference" TEXT,
  ADD COLUMN "isLegacy" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "contentSha256" TEXT;

ALTER TABLE "HealthConsent"
  ADD COLUMN "policyContentSha256" TEXT,
  ADD COLUMN "legacyBackfill" JSONB;

ALTER TABLE "SharePermission"
  ADD COLUMN "legacyBackfill" JSONB;

-- Policy guard: content hash, content immutability outside DRAFT, review
-- attestation only at creation, legacy flag fixed at creation.
CREATE FUNCTION "femme_consent_policy_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" <> 'DRAFT' AND (
      NEW."type" IS DISTINCT FROM OLD."type" OR
      NEW."purposeKey" IS DISTINCT FROM OLD."purposeKey" OR
      NEW."version" IS DISTINCT FROM OLD."version" OR
      NEW."title" IS DISTINCT FROM OLD."title" OR
      NEW."summary" IS DISTINCT FROM OLD."summary" OR
      NEW."policyText" IS DISTINCT FROM OLD."policyText"
    ) THEN
      RAISE EXCEPTION 'Consent policy content is immutable once it leaves DRAFT'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."reviewStatus" IS DISTINCT FROM OLD."reviewStatus" OR
       NEW."reviewApprovedBy" IS DISTINCT FROM OLD."reviewApprovedBy" OR
       NEW."reviewApprovedAt" IS DISTINCT FROM OLD."reviewApprovedAt" OR
       NEW."reviewReference" IS DISTINCT FROM OLD."reviewReference" THEN
      RAISE EXCEPTION 'Consent policy review attestation is set only when the policy is created'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."isLegacy" IS DISTINCT FROM OLD."isLegacy" THEN
      RAISE EXCEPTION 'Consent policy legacy marker cannot change'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  NEW."contentSha256" := encode(sha256(convert_to(
    NEW."type"::text || E'\n' || NEW."purposeKey" || E'\n' || NEW."version" || E'\n' ||
    NEW."title" || E'\n' || NEW."summary" || E'\n' || NEW."policyText", 'UTF8')), 'hex');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ConsentPolicy_guard"
  BEFORE INSERT OR UPDATE ON "ConsentPolicy"
  FOR EACH ROW EXECUTE FUNCTION "femme_consent_policy_guard"();

-- Hash existing policies (no content change).
UPDATE "ConsentPolicy" SET "contentSha256" = NULL;

-- Seed placeholder policies (DRAFT, NOT LEGALLY REVIEWED). Idempotent.
INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "reviewStatus", "createdAt", "updatedAt")
VALUES
  ('cpol_placeholder_personal_health_management', 'HEALTH_DATA_PROCESSING'::"ConsentType", 'PERSONAL_HEALTH_MANAGEMENT', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Managing your own health records', 'Storing your health records and letting you view, add, correct and delete them. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Managing your own health records.\nStoring your health records and letting you view, add, correct and delete them.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_clinical_care', 'THIRD_PARTY_SHARING'::"ConsentType", 'CLINICAL_CARE', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Sharing with people providing your care', 'Letting a clinician you choose read the records you share with them, for your care. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Sharing with people providing your care.\nLetting a clinician you choose read the records you share with them, for your care.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_cycle_prediction', 'AI_PROCESSING'::"ConsentType", 'CYCLE_PREDICTION', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Cycle predictions', 'Calculating personalised period, ovulation and fertile-window estimates from your cycle records. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Cycle predictions.\nCalculating personalised period, ovulation and fertile-window estimates from your cycle records.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_document_review', 'DOCUMENT_PROCESSING'::"ConsentType", 'DOCUMENT_REVIEW', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Reading values from your medical documents', 'Extracting values from documents you upload so you can review and confirm them. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Reading values from your medical documents.\nExtracting values from documents you upload so you can review and confirm them.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_ai_health_assistance', 'AI_PROCESSING'::"ConsentType", 'AI_HEALTH_ASSISTANCE', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] FEMME AI health explanations', 'Letting FEMME AI use your authorised records to explain your health information. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: FEMME AI health explanations.\nLetting FEMME AI use your authorised records to explain your health information.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_cross_condition_intelligence', 'AI_PROCESSING'::"ConsentType", 'CROSS_CONDITION_INTELLIGENCE', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Connections across your conditions', 'Analysing approved relationships between your conditions, symptoms and cycle. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Connections across your conditions.\nAnalysing approved relationships between your conditions, symptoms and cycle.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_analytics', 'ANALYTICS'::"ConsentType", 'ANALYTICS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Product analytics', 'Using your information for approved, privacy-preserving product analytics. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Product analytics.\nUsing your information for approved, privacy-preserving product analytics.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_research', 'RESEARCH'::"ConsentType", 'RESEARCH', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Research', 'Using your information for a specific, approved research purpose. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Research.\nUsing your information for a specific, approved research purpose.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_ai_memory_retention', 'AI_PROCESSING'::"ConsentType", 'AI_MEMORY_RETENTION', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] FEMME AI memory', 'Letting FEMME AI remember earlier conversations with you. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: FEMME AI memory.\nLetting FEMME AI remember earlier conversations with you.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_ai_category_access', 'AI_PROCESSING'::"ConsentType", 'AI_CATEGORY_ACCESS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Health categories FEMME AI may use', 'Choosing which categories of your records (reproductive, conditions, documents, behaviour and others) FEMME AI may use. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Health categories FEMME AI may use.\nChoosing which categories of your records (reproductive, conditions, documents, behaviour and others) FEMME AI may use.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_wearable_data', 'DEVICE_DATA_PROCESSING'::"ConsentType", 'WEARABLE_DATA', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Wearable data', 'Importing data from wearables you connect. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Wearable data.\nImporting data from wearables you connect.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_device_usage_data', 'DEVICE_DATA_PROCESSING'::"ConsentType", 'DEVICE_USAGE_DATA', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Device usage', 'Collecting device-usage summaries such as screen time. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Device usage.\nCollecting device-usage summaries such as screen time.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW()),
  ('cpol_placeholder_behavioural_signals', 'DEVICE_DATA_PROCESSING'::"ConsentType", 'BEHAVIOURAL_SIGNALS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Behaviour and routine signals', 'Collecting daily-routine and wellness signals for personalised experiences. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Behaviour and routine signals.\nCollecting daily-routine and wellness signals for personalised experiences.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW())
ON CONFLICT ("type", "purposeKey", "version") DO NOTHING;

-- TD-12 backfill (ADR-035). Legacy policies preserve the relationship of
-- decisions that recorded no policy; they are RETIRED and never evidence of
-- consent to any text.
INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "retiredAt", "isLegacy", "createdAt", "updatedAt")
SELECT DISTINCT
  'cpol_legacy_' || md5(hc."type"::text || ':' || COALESCE(hc."purposeKey", 'LEGACY_UNSPECIFIED')),
  hc."type",
  COALESCE(hc."purposeKey", 'LEGACY_UNSPECIFIED'),
  'legacy-unrecorded',
  'Legacy decision record — no policy text was recorded',
  'Links consent decisions recorded before policy versioning. It is not a consent policy.',
  'LEGACY RECORD — NOT A CONSENT POLICY. These consent decisions were recorded before FEMME stored the policy text presented to the user. No policy text is known for them, so they are not evidence that informed consent was given to any text, and they never authorise processing.',
  'RETIRED'::"ConsentPolicyStatus",
  NOW(),
  true,
  NOW(),
  NOW()
FROM "HealthConsent" hc
WHERE hc."policyId" IS NULL
ON CONFLICT ("type", "purposeKey", "version") DO NOTHING;

UPDATE "HealthConsent" hc
SET
  "legacyBackfill" = jsonb_build_object(
    'migration', '20261205130100_consent_policy_governance',
    'backfilledAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'originalPolicyId', hc."policyId",
    'originalPurposeKey', hc."purposeKey",
    'note', 'Backfilled for NOT NULL. Fields that were missing were not recorded at decision time; this decision is not evidence of informed consent to any policy text and never authorises processing.'
  ),
  "policyId" = COALESCE(hc."policyId",
    'cpol_legacy_' || md5(hc."type"::text || ':' || COALESCE(hc."purposeKey", 'LEGACY_UNSPECIFIED'))),
  "purposeKey" = COALESCE(hc."purposeKey", 'LEGACY_UNSPECIFIED')
WHERE hc."policyId" IS NULL OR hc."purposeKey" IS NULL;

UPDATE "SharePermission" sp
SET
  "legacyBackfill" = jsonb_build_object(
    'migration', '20261205130100_consent_policy_governance',
    'backfilledAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'originalPurposeKey', sp."purposeKey",
    'note', 'No purpose was recorded for this share. LEGACY_UNSPECIFIED_PURPOSE never matches an access purpose, so the share stays denied.'
  ),
  "purposeKey" = 'LEGACY_UNSPECIFIED_PURPOSE'
WHERE sp."purposeKey" IS NULL;

-- AlterTable
ALTER TABLE "HealthConsent" ALTER COLUMN "policyId" SET NOT NULL;
ALTER TABLE "HealthConsent" ALTER COLUMN "purposeKey" SET NOT NULL;
ALTER TABLE "SharePermission" ALTER COLUMN "purposeKey" SET NOT NULL;

-- Constraints
ALTER TABLE "ConsentPolicy"
  ADD CONSTRAINT "ConsentPolicy_legacy_is_retired"
    CHECK (NOT "isLegacy" OR "status" = 'RETIRED'),
  ADD CONSTRAINT "ConsentPolicy_review_attested"
    CHECK ("reviewStatus" <> 'LEGALLY_REVIEWED' OR (
      "reviewApprovedBy" IS NOT NULL AND "reviewApprovedAt" IS NOT NULL AND "reviewReference" IS NOT NULL)),
  ADD CONSTRAINT "ConsentPolicy_reviewed_has_no_placeholder_marker"
    CHECK ("reviewStatus" <> 'LEGALLY_REVIEWED' OR (
      position('NOT LEGALLY REVIEWED' IN upper("policyText")) = 0 AND
      position('PLACEHOLDER' IN upper("title")) = 0));

ALTER TABLE "HealthConsent"
  ADD CONSTRAINT "HealthConsent_legacy_purpose_only_backfilled"
    CHECK ("purposeKey" NOT LIKE 'LEGACY\_%' OR "legacyBackfill" IS NOT NULL);

ALTER TABLE "SharePermission"
  ADD CONSTRAINT "SharePermission_legacy_purpose_only_backfilled"
    CHECK ("purposeKey" NOT LIKE 'LEGACY\_%' OR "legacyBackfill" IS NOT NULL);

-- Consent decisions are append-only: evidence columns never change.
-- (expiresAt stays writable for the expiry lifecycle.)
CREATE FUNCTION "femme_health_consent_append_only"() RETURNS trigger AS $$
BEGIN
  IF (NEW."userId", NEW."policyId", NEW."type", NEW."status", NEW."purposeKey", NEW."policyVersion",
      NEW."purpose", NEW."grantedAt", NEW."withdrawnAt", NEW."createdAt", NEW."policyContentSha256",
      NEW."legacyBackfill")
     IS DISTINCT FROM
     (OLD."userId", OLD."policyId", OLD."type", OLD."status", OLD."purposeKey", OLD."policyVersion",
      OLD."purpose", OLD."grantedAt", OLD."withdrawnAt", OLD."createdAt", OLD."policyContentSha256",
      OLD."legacyBackfill") THEN
    RAISE EXCEPTION 'Consent decisions are append-only; record a new decision instead'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "HealthConsent_append_only"
  BEFORE UPDATE ON "HealthConsent"
  FOR EACH ROW EXECUTE FUNCTION "femme_health_consent_append_only"();

COMMIT;
