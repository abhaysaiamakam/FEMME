-- Rollback for 20261205170000_profile_foundation (M1.5 stage A).
-- Refuses (changing nothing) once anything was recorded through the new model: profile revisions,
-- reviewed/dismissed/deleted legacy data, profiles created since (their legacy columns are NULL),
-- or changed preferences. The legacy columns were never modified, so restoring them is lossless.
-- Run in one transaction.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "RecordRevision" WHERE "recordTable" = 'HealthProfile') THEN
    RAISE EXCEPTION 'Rollback refused: profile revisions exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "ProfileLegacyData" WHERE "reviewState" <> 'UNREVIEWED') THEN
    RAISE EXCEPTION 'Rollback refused: legacy profile data has been reviewed';
  END IF;
  IF (SELECT count(*) FROM "ProfileLegacyData") <> (
       (SELECT count(*) FROM "HealthProfile" WHERE "reproductiveHistory" IS NOT NULL)
     + (SELECT count(*) FROM "HealthProfile" WHERE "familyHistory" IS NOT NULL)
     + (SELECT count(*) FROM "HealthProfile" WHERE "profileMetadata" IS NOT NULL)) THEN
    RAISE EXCEPTION 'Rollback refused: legacy profile data has been deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM "HealthProfile" WHERE "timezone" IS NULL OR "preferredLanguage" IS NULL) THEN
    RAISE EXCEPTION 'Rollback refused: profiles were created under the new model';
  END IF;
  IF EXISTS (SELECT 1 FROM "UserPreferences" WHERE "version" > 1) OR EXISTS (SELECT 1 FROM "NotificationPreference")
     OR (SELECT count(*) FROM "UserPreferences") <> (SELECT count(*) FROM "HealthProfile") THEN
    RAISE EXCEPTION 'Rollback refused: preferences were changed';
  END IF;
END $$;

DROP TRIGGER "ProfileLegacyData_guard" ON "ProfileLegacyData";
DROP FUNCTION "femme_profile_legacy_guard"();
DROP TABLE "ProfileLegacyData";
DROP TABLE "NotificationPreference";
DROP TABLE "UserPreferences";

DROP TRIGGER "HealthProfile_revision_capture" ON "HealthProfile";
DROP TRIGGER "HealthProfile_revision_cleanup" ON "HealthProfile";
DROP TRIGGER "HealthProfile_legacy_freeze" ON "HealthProfile";
DROP FUNCTION "femme_health_profile_legacy_freeze"();
DROP TRIGGER "HealthProfile_provenance_guard" ON "HealthProfile";

-- Restore the M2.2 capture function (no column exclusion).
CREATE OR REPLACE FUNCTION "femme_record_revision_capture"() RETURNS trigger AS $$
DECLARE
  internal text[] := ARRAY['updatedAt', 'revision', 'lastCorrectedAt', 'revisionBaselineLegacy'];
  old_state jsonb := to_jsonb(OLD) - internal;
  new_state jsonb := to_jsonb(NEW) - internal;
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
    to_jsonb(OLD), COALESCE(changed, ARRAY[]::text[]),
    actor_kind::"RevisionActorKind", actor_id, wf, reason::"RevisionReason", note, now()
  );

  NEW."revision" := OLD."revision" + 1;
  IF reason = 'USER_CORRECTION' THEN
    NEW."lastCorrectedAt" := now();
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


ALTER TABLE "HealthProfile"
  DROP CONSTRAINT "HealthProfile_provenance_valid",
  DROP CONSTRAINT "HealthProfile_birth_date_range",
  DROP CONSTRAINT "HealthProfile_review_flag_unresolved_only",
  DROP COLUMN "birthDate",
  DROP COLUMN "birthDateReviewRequired",
  DROP COLUMN "source",
  DROP COLUMN "verification",
  DROP COLUMN "inputChannel",
  DROP COLUMN "revision",
  DROP COLUMN "lastCorrectedAt",
  DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "HealthProfile"
  ALTER COLUMN "timezone" SET DEFAULT 'Asia/Kolkata', ALTER COLUMN "timezone" SET NOT NULL,
  ALTER COLUMN "preferredLanguage" SET DEFAULT 'en', ALTER COLUMN "preferredLanguage" SET NOT NULL;

DROP TYPE "LegacyReviewState";
DROP TYPE "ProfileLegacySource";
DROP TYPE "NotificationChannel";
DROP TYPE "NotificationCategory";
DROP TYPE "ExplanationDetail";
DROP TYPE "InteractionMode";
DROP TYPE "GlucoseUnit";
DROP TYPE "TemperatureUnit";
DROP TYPE "HeightUnit";
DROP TYPE "WeightUnit";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205170000_profile_foundation';

COMMIT;
