-- M1.5 stage A: profile foundation (ADR-045, ADR-047, ADR-048, ADR-049; plan §3.2, §6).
-- * HealthProfile: civil birth date, provenance (ADR-041), revisions (ADR-043); legacy columns
--   (dateOfBirth, timezone, preferredLanguage, reproductiveHistory, familyHistory, profileMetadata)
--   frozen and kept (dropped only after M2.7 export, OD-8); excluded from revision snapshots.
-- * UserPreferences / NotificationPreference (timezone and language copied, not moved).
-- * ProfileLegacyData: every non-NULL legacy JSON value copied unchanged, hash-verified; owner-only.
-- Wrapped in a transaction (TD-31). Rollback: prisma/rollback/20261205170000_profile_foundation.down.sql

BEGIN;

CREATE TYPE "WeightUnit" AS ENUM ('KG', 'LB');
CREATE TYPE "HeightUnit" AS ENUM ('CM', 'FT_IN');
CREATE TYPE "TemperatureUnit" AS ENUM ('CELSIUS', 'FAHRENHEIT');
CREATE TYPE "GlucoseUnit" AS ENUM ('MG_DL', 'MMOL_L');
CREATE TYPE "InteractionMode" AS ENUM ('TEXT', 'VOICE');
CREATE TYPE "ExplanationDetail" AS ENUM ('BRIEF', 'DETAILED');
CREATE TYPE "NotificationCategory" AS ENUM ('SECURITY', 'REMINDERS', 'HEALTH_INSIGHTS', 'PRODUCT_UPDATES');
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'PUSH', 'IN_APP');
CREATE TYPE "ProfileLegacySource" AS ENUM ('REPRODUCTIVE_HISTORY', 'FAMILY_HISTORY', 'PROFILE_METADATA');
CREATE TYPE "LegacyReviewState" AS ENUM ('UNREVIEWED', 'REVIEWED', 'DISMISSED');

-- ---------------------------------------------------------------------------
-- HealthProfile
-- ---------------------------------------------------------------------------
ALTER TABLE "HealthProfile"
  ADD COLUMN "birthDate" DATE,
  ADD COLUMN "birthDateReviewRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
  ADD COLUMN "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  -- The channel of existing profiles can't be proven (ADR-041 P2).
  ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED',
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "lastCorrectedAt" TIMESTAMP(3),
  ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "HealthProfile" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "HealthProfile" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "HealthProfile"
  ALTER COLUMN "timezone" DROP NOT NULL, ALTER COLUMN "timezone" DROP DEFAULT,
  ALTER COLUMN "preferredLanguage" DROP NOT NULL, ALTER COLUMN "preferredLanguage" DROP DEFAULT;

-- Birth date: only an exact calendar date (midnight UTC, past, from 1900) is unambiguous. Any other
-- legacy value is not guessed: it stays in the frozen "dateOfBirth" and the profile is flagged.
UPDATE "HealthProfile"
SET "birthDate" = "dateOfBirth"::date
WHERE "dateOfBirth" IS NOT NULL
  AND "dateOfBirth" = date_trunc('day', "dateOfBirth")
  AND "dateOfBirth"::date <= CURRENT_DATE
  AND "dateOfBirth"::date >= DATE '1900-01-01';
UPDATE "HealthProfile" SET "birthDateReviewRequired" = true WHERE "dateOfBirth" IS NOT NULL AND "birthDate" IS NULL;

ALTER TABLE "HealthProfile"
  ADD CONSTRAINT "HealthProfile_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "HealthProfile_birth_date_range" CHECK ("birthDate" IS NULL OR "birthDate" >= DATE '1900-01-01'),
  ADD CONSTRAINT "HealthProfile_review_flag_unresolved_only" CHECK (NOT "birthDateReviewRequired" OR "birthDate" IS NULL);

CREATE TRIGGER "HealthProfile_provenance_guard" BEFORE INSERT OR UPDATE ON "HealthProfile" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

-- Legacy columns are frozen: NULL on new profiles, never changed afterwards. The review flag is set
-- only by this migration and can only be cleared.
CREATE FUNCTION "femme_health_profile_legacy_freeze"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateOfBirth" IS NOT NULL OR NEW."timezone" IS NOT NULL OR NEW."preferredLanguage" IS NOT NULL
       OR NEW."reproductiveHistory" IS NOT NULL OR NEW."familyHistory" IS NOT NULL OR NEW."profileMetadata" IS NOT NULL
       OR NEW."birthDateReviewRequired" THEN
      RAISE EXCEPTION 'Legacy profile columns are frozen' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."dateOfBirth" IS DISTINCT FROM OLD."dateOfBirth"
     OR NEW."timezone" IS DISTINCT FROM OLD."timezone"
     OR NEW."preferredLanguage" IS DISTINCT FROM OLD."preferredLanguage"
     OR NEW."reproductiveHistory" IS DISTINCT FROM OLD."reproductiveHistory"
     OR NEW."familyHistory" IS DISTINCT FROM OLD."familyHistory"
     OR NEW."profileMetadata" IS DISTINCT FROM OLD."profileMetadata" THEN
    RAISE EXCEPTION 'Legacy profile columns are frozen' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."birthDateReviewRequired" AND NOT OLD."birthDateReviewRequired" THEN
    RAISE EXCEPTION 'The birth-date review flag can only be cleared' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "HealthProfile_legacy_freeze" BEFORE INSERT OR UPDATE ON "HealthProfile" FOR EACH ROW EXECUTE FUNCTION "femme_health_profile_legacy_freeze"();

-- Revision capture can exclude named columns from history (trigger arguments). Tables created
-- before M1.5 pass none, so their behaviour is unchanged.
CREATE OR REPLACE FUNCTION "femme_record_revision_capture"() RETURNS trigger AS $$
DECLARE
  internal text[] := ARRAY['updatedAt', 'revision', 'lastCorrectedAt', 'revisionBaselineLegacy'];
  -- Columns a table excludes from history (trigger arguments, M1.5): frozen
  -- legacy columns whose content must never leave their owner-only store.
  excluded text[] := COALESCE(TG_ARGV::text[], ARRAY[]::text[]);
  old_state jsonb := to_jsonb(OLD) - internal - excluded;
  new_state jsonb := to_jsonb(NEW) - internal - excluded;
  raw text;
  ctx jsonb;
  actor_kind text;
  actor_id text;
  wf text;
  reason text;
  note text;
  changed text[];
BEGIN
  IF NEW."revision" IS DISTINCT FROM OLD."revision"
     OR NEW."lastCorrectedAt" IS DISTINCT FROM OLD."lastCorrectedAt"
     OR NEW."revisionBaselineLegacy" IS DISTINCT FROM OLD."revisionBaselineLegacy" THEN
    RAISE EXCEPTION 'Revision fields are maintained by the database' USING ERRCODE = 'check_violation';
  END IF;

  -- A no-op write (only timestamps) is not a revision.
  IF new_state = old_state THEN
    RETURN NEW;
  END IF;

  IF pg_trigger_depth() > 1 THEN
    -- Called from another trigger: a foreign-key action (ON DELETE SET NULL) cleared a link
    -- because the linked record was deleted. Recorded as a system revision; the snapshot keeps
    -- the link that was removed. Applications cannot claim this workflow.
    raw := jsonb_build_object('actorKind', 'SYSTEM', 'actorId', 'database', 'workflow', 'LINKED_RECORD_REMOVED',
                              'reasonCode', 'LINKED_RECORD_REMOVED')::text;
  ELSE
    raw := current_setting('femme.revision_context', true);
  END IF;

  IF raw IS NULL OR raw = '' THEN
    RAISE EXCEPTION 'Revision context required: health records are never updated without actor, workflow and reason'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    ctx := raw::jsonb;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Invalid revision context' USING ERRCODE = 'check_violation';
  END;

  actor_kind := ctx->>'actorKind';
  actor_id := ctx->>'actorId';
  wf := ctx->>'workflow';
  reason := ctx->>'reasonCode';
  note := ctx->>'note';

  IF actor_kind IN ('IMPORT', 'AI') THEN
    RAISE EXCEPTION 'Imports and AI never overwrite health records; they create new records or proposals for explicit reconciliation'
      USING ERRCODE = 'check_violation';
  END IF;

  IF actor_kind IS NULL OR actor_id IS NULL OR wf IS NULL OR reason IS NULL
     OR NOT ("femme_revision_workflow_allowed"(actor_kind, wf)
             OR (pg_trigger_depth() > 1 AND actor_kind = 'SYSTEM' AND wf = 'LINKED_RECORD_REMOVED')) THEN
    RAISE EXCEPTION 'Invalid revision context: actor kind %, workflow %', actor_kind, wf USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."userId" IS DISTINCT FROM OLD."userId" THEN
    RAISE EXCEPTION 'Record ownership cannot change' USING ERRCODE = 'check_violation';
  END IF;

  IF actor_kind = 'PATIENT' AND actor_id <> OLD."userId" THEN
    RAISE EXCEPTION 'A patient can only revise her own records' USING ERRCODE = 'check_violation';
  END IF;

  -- A patient edit or correction never confers clinician verification (refinement F).
  IF actor_kind = 'PATIENT' AND new_state->>'verification' = 'CLINICIAN_CONFIRMED'
     AND old_state->>'verification' IS DISTINCT FROM 'CLINICIAN_CONFIRMED' THEN
    RAISE EXCEPTION 'A patient edit never confers clinician verification' USING ERRCODE = 'check_violation';
  END IF;

  -- Document evidence links survive corrections; only a foreign-key action (the linked
  -- document or observation was deleted) may clear them.
  IF pg_trigger_depth() = 1 AND (
       new_state->'sourceDocumentId' IS DISTINCT FROM old_state->'sourceDocumentId'
       OR new_state->'sourceObservationId' IS DISTINCT FROM old_state->'sourceObservationId') THEN
    RAISE EXCEPTION 'Document evidence links cannot be changed by an edit' USING ERRCODE = 'check_violation';
  END IF;

  SELECT array_agg(n.key ORDER BY n.key) INTO changed
  FROM jsonb_each(new_state) n
  WHERE n.value IS DISTINCT FROM old_state -> n.key;

  INSERT INTO "RecordRevision"
    ("id", "recordTable", "recordId", "userId", "revision", "snapshotKind", "snapshot", "changedFields",
     "actorKind", "actorId", "workflow", "reasonCode", "note", "createdAt")
  VALUES (
    'rev_' || replace(gen_random_uuid()::text, '-', ''),
    TG_TABLE_NAME, OLD."id", OLD."userId", OLD."revision",
    (CASE WHEN OLD."revision" = 1 AND OLD."revisionBaselineLegacy" THEN 'MIGRATION_BASELINE' ELSE 'PRIOR_STATE' END)::"RevisionSnapshotKind",
    to_jsonb(OLD) - excluded, COALESCE(changed, ARRAY[]::text[]),
    actor_kind::"RevisionActorKind", actor_id, wf, reason::"RevisionReason", note, now()
  );

  NEW."revision" := OLD."revision" + 1;
  IF reason = 'USER_CORRECTION' THEN
    NEW."lastCorrectedAt" := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE TRIGGER "HealthProfile_revision_capture" BEFORE UPDATE ON "HealthProfile" FOR EACH ROW
  EXECUTE FUNCTION "femme_record_revision_capture"('dateOfBirth', 'timezone', 'preferredLanguage', 'reproductiveHistory', 'familyHistory', 'profileMetadata');
CREATE TRIGGER "HealthProfile_revision_cleanup" AFTER DELETE ON "HealthProfile" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

-- ---------------------------------------------------------------------------
-- Preferences (copied from the profile; the profile columns are kept, frozen)
-- ---------------------------------------------------------------------------
CREATE TABLE "UserPreferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "weightUnit" "WeightUnit",
    "heightUnit" "HeightUnit",
    "temperatureUnit" "TemperatureUnit",
    "glucoseUnit" "GlucoseUnit",
    "interactionMode" "InteractionMode",
    "explanationDetail" "ExplanationDetail",
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserPreferences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UserPreferences_version_positive" CHECK ("version" >= 1),
    CONSTRAINT "UserPreferences_time_zone_shape" CHECK (char_length("timeZone") BETWEEN 1 AND 64),
    CONSTRAINT "UserPreferences_language_shape" CHECK (char_length("language") BETWEEN 2 AND 20)
);
CREATE UNIQUE INDEX "UserPreferences_userId_key" ON "UserPreferences"("userId");
ALTER TABLE "UserPreferences" ADD CONSTRAINT "UserPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Values are copied as stored, without reinterpretation; the service validates them when used.
INSERT INTO "UserPreferences" ("id", "userId", "timeZone", "language", "createdAt", "updatedAt")
SELECT 'pref_' || replace(gen_random_uuid()::text, '-', ''), "userId", "timezone", "preferredLanguage", now(), now()
FROM "HealthProfile";

CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id"),
    -- Security notifications cannot be disabled.
    CONSTRAINT "NotificationPreference_security_enabled" CHECK ("category" <> 'SECURITY' OR "enabled")
);
CREATE UNIQUE INDEX "NotificationPreference_userId_category_channel_key" ON "NotificationPreference"("userId", "category", "channel");
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Legacy profile JSON (ADR-048): semantic (JSONB value) preservation, verified
-- ---------------------------------------------------------------------------
CREATE TABLE "ProfileLegacyData" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceColumn" "ProfileLegacySource" NOT NULL,
    "originalJson" JSONB NOT NULL,
    "valueKind" TEXT NOT NULL,
    "contentSha256" TEXT NOT NULL,
    "hashScheme" TEXT NOT NULL,
    "reviewState" "LegacyReviewState" NOT NULL DEFAULT 'UNREVIEWED',
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProfileLegacyData_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProfileLegacyData_value_kind" CHECK ("valueKind" = jsonb_typeof("originalJson")),
    CONSTRAINT "ProfileLegacyData_hash" CHECK (
      "hashScheme" = 'sha256:pg-jsonb-text:v1'
      AND "contentSha256" = encode(sha256(convert_to("originalJson"::text, 'UTF8')), 'hex')),
    CONSTRAINT "ProfileLegacyData_review" CHECK (("reviewState" = 'UNREVIEWED') = ("reviewedAt" IS NULL))
);
CREATE UNIQUE INDEX "ProfileLegacyData_userId_sourceColumn_key" ON "ProfileLegacyData"("userId", "sourceColumn");
ALTER TABLE "ProfileLegacyData" ADD CONSTRAINT "ProfileLegacyData_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every non-NULL value (including {}, [] and JSON null) is copied; SQL NULL creates no row.
INSERT INTO "ProfileLegacyData" ("id", "userId", "sourceColumn", "originalJson", "valueKind", "contentSha256", "hashScheme")
SELECT 'pld_' || replace(gen_random_uuid()::text, '-', ''), s."userId", s."sourceColumn", s.value, jsonb_typeof(s.value),
       encode(sha256(convert_to(s.value::text, 'UTF8')), 'hex'), 'sha256:pg-jsonb-text:v1'
FROM (
  SELECT "userId", 'REPRODUCTIVE_HISTORY'::"ProfileLegacySource" AS "sourceColumn", "reproductiveHistory" AS value FROM "HealthProfile" WHERE "reproductiveHistory" IS NOT NULL
  UNION ALL
  SELECT "userId", 'FAMILY_HISTORY'::"ProfileLegacySource", "familyHistory" FROM "HealthProfile" WHERE "familyHistory" IS NOT NULL
  UNION ALL
  SELECT "userId", 'PROFILE_METADATA'::"ProfileLegacySource", "profileMetadata" FROM "HealthProfile" WHERE "profileMetadata" IS NOT NULL
) s;

-- Verify every copy against its source (value equality, hash, kind) and the per-column counts.
DO $$
DECLARE
  problems int;
BEGIN
  SELECT count(*) INTO problems
  FROM (
    SELECT "userId", 'REPRODUCTIVE_HISTORY'::"ProfileLegacySource" AS src, "reproductiveHistory" AS value FROM "HealthProfile" WHERE "reproductiveHistory" IS NOT NULL
    UNION ALL
    SELECT "userId", 'FAMILY_HISTORY'::"ProfileLegacySource", "familyHistory" FROM "HealthProfile" WHERE "familyHistory" IS NOT NULL
    UNION ALL
    SELECT "userId", 'PROFILE_METADATA'::"ProfileLegacySource", "profileMetadata" FROM "HealthProfile" WHERE "profileMetadata" IS NOT NULL
  ) s
  LEFT JOIN "ProfileLegacyData" l ON l."userId" = s."userId" AND l."sourceColumn" = s.src
  WHERE l."id" IS NULL
     OR l."originalJson" IS DISTINCT FROM s.value
     OR l."valueKind" IS DISTINCT FROM jsonb_typeof(s.value)
     OR l."contentSha256" IS DISTINCT FROM encode(sha256(convert_to(s.value::text, 'UTF8')), 'hex');

  IF problems > 0 THEN
    RAISE EXCEPTION 'Legacy profile data verification failed for % value(s)', problems;
  END IF;

  IF (SELECT count(*) FROM "ProfileLegacyData") <> (
       (SELECT count(*) FROM "HealthProfile" WHERE "reproductiveHistory" IS NOT NULL)
     + (SELECT count(*) FROM "HealthProfile" WHERE "familyHistory" IS NOT NULL)
     + (SELECT count(*) FROM "HealthProfile" WHERE "profileMetadata" IS NOT NULL)) THEN
    RAISE EXCEPTION 'Legacy profile data count mismatch';
  END IF;

  IF (SELECT count(*) FROM "UserPreferences") <> (SELECT count(*) FROM "HealthProfile") THEN
    RAISE EXCEPTION 'Preference copy count mismatch';
  END IF;
END $$;

-- Content is immutable and written only by this migration; only the review state moves forward, once.
CREATE FUNCTION "femme_profile_legacy_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Legacy profile data is written only by its migration' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."userId" IS DISTINCT FROM OLD."userId" OR NEW."sourceColumn" IS DISTINCT FROM OLD."sourceColumn"
     OR NEW."originalJson" IS DISTINCT FROM OLD."originalJson" OR NEW."valueKind" IS DISTINCT FROM OLD."valueKind"
     OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256" OR NEW."hashScheme" IS DISTINCT FROM OLD."hashScheme"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Legacy profile data is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."reviewState" IS DISTINCT FROM OLD."reviewState" AND OLD."reviewState" <> 'UNREVIEWED' THEN
    RAISE EXCEPTION 'Legacy profile data has already been reviewed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ProfileLegacyData_guard" BEFORE INSERT OR UPDATE ON "ProfileLegacyData" FOR EACH ROW EXECUTE FUNCTION "femme_profile_legacy_guard"();

COMMIT;
