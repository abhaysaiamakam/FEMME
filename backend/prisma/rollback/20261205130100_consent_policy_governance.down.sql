-- Rollback for migration 20261205130100_consent_policy_governance (M1.3).
-- Restores the pre-M1.3 schema and the original NULL values recorded in
-- "legacyBackfill". Run with the previous application version only, inside
-- one transaction:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <this file>
--
-- Refuses (and changes nothing) when rolling back would lose consent
-- evidence: decisions recorded against seeded placeholder policies, or any
-- legally reviewed policy. The DEVICE_DATA_PROCESSING enum value added by
-- 20261205130000 is left in place (PostgreSQL cannot drop enum values); it is
-- unused once the placeholder policies are removed.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "HealthConsent" hc
    WHERE hc."policyId" LIKE 'cpol\_placeholder\_%'
  ) THEN
    RAISE EXCEPTION 'Rollback refused: consent decisions reference seeded placeholder policies';
  END IF;

  IF EXISTS (SELECT 1 FROM "ConsentPolicy" WHERE "reviewStatus" = 'LEGALLY_REVIEWED') THEN
    RAISE EXCEPTION 'Rollback refused: legally reviewed policies exist and would lose their attestation';
  END IF;
END $$;

DROP TRIGGER "HealthConsent_append_only" ON "HealthConsent";
DROP FUNCTION "femme_health_consent_append_only"();

ALTER TABLE "HealthConsent" DROP CONSTRAINT "HealthConsent_legacy_purpose_only_backfilled";
ALTER TABLE "SharePermission" DROP CONSTRAINT "SharePermission_legacy_purpose_only_backfilled";
ALTER TABLE "ConsentPolicy"
  DROP CONSTRAINT "ConsentPolicy_legacy_is_retired",
  DROP CONSTRAINT "ConsentPolicy_review_attested",
  DROP CONSTRAINT "ConsentPolicy_reviewed_has_no_placeholder_marker";

ALTER TABLE "HealthConsent" ALTER COLUMN "policyId" DROP NOT NULL;
ALTER TABLE "HealthConsent" ALTER COLUMN "purposeKey" DROP NOT NULL;
ALTER TABLE "SharePermission" ALTER COLUMN "purposeKey" DROP NOT NULL;

-- Restore the values the backfill replaced.
UPDATE "HealthConsent"
SET "policyId" = "legacyBackfill"->>'originalPolicyId',
    "purposeKey" = "legacyBackfill"->>'originalPurposeKey'
WHERE "legacyBackfill" IS NOT NULL;

UPDATE "SharePermission"
SET "purposeKey" = "legacyBackfill"->>'originalPurposeKey'
WHERE "legacyBackfill" IS NOT NULL;

DROP TRIGGER "ConsentPolicy_guard" ON "ConsentPolicy";
DROP FUNCTION "femme_consent_policy_guard"();

DELETE FROM "ConsentPolicy" WHERE "isLegacy";
DELETE FROM "ConsentPolicy" WHERE "id" LIKE 'cpol\_placeholder\_%';

ALTER TABLE "HealthConsent" DROP COLUMN "policyContentSha256", DROP COLUMN "legacyBackfill";
ALTER TABLE "SharePermission" DROP COLUMN "legacyBackfill";
ALTER TABLE "ConsentPolicy"
  DROP COLUMN "reviewStatus",
  DROP COLUMN "reviewApprovedBy",
  DROP COLUMN "reviewApprovedAt",
  DROP COLUMN "reviewReference",
  DROP COLUMN "isLegacy",
  DROP COLUMN "contentSha256";

DROP TYPE "ConsentPolicyReviewStatus";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205130100_consent_policy_governance';

COMMIT;
