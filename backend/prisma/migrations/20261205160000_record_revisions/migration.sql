-- M2.2 Correction history & record revisions (ADR-043, ADR-044).
-- * revision / lastCorrectedAt / revisionBaselineLegacy on every editable health table;
--   existing rows start at revision 1 as a migration baseline (history before M2.2 is unknown).
-- * RecordRevision: append-only snapshots written only by the capture trigger, in the same
--   statement as the update; transaction-local context required; IMPORT/AI refused;
--   PATIENT actor must own the record; allow-listed workflows only.
-- * Revisions are deleted with their record (user deletion or account cascade); direct
--   updates and deletes of revisions are refused. Retention/legal hold: M2.7.
-- * Measurement.updatedAt (existing rows: createdAt, no later update known) and lossless
--   blood-pressure pairing; legacy rows paired only on unambiguous exact matches, the rest
--   flagged for review.
-- Wrapped in a transaction (TD-31).
-- Rollback: prisma/rollback/20261205160000_record_revisions.down.sql

BEGIN;

CREATE TYPE "RevisionActorKind" AS ENUM ('PATIENT', 'CLINICIAN', 'STAFF', 'SYSTEM', 'IMPORT', 'AI');
CREATE TYPE "RevisionReason" AS ENUM ('USER_EDIT', 'USER_CORRECTION', 'STATUS_CHANGE', 'LINKED_RECORD_REMOVED');
CREATE TYPE "RevisionSnapshotKind" AS ENUM ('PRIOR_STATE', 'MIGRATION_BASELINE');

CREATE TABLE "RecordRevision" (
    "id" TEXT NOT NULL,
    "recordTable" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshotKind" "RevisionSnapshotKind" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changedFields" TEXT[],
    "actorKind" "RevisionActorKind" NOT NULL,
    "actorId" TEXT NOT NULL,
    "workflow" TEXT NOT NULL,
    "reasonCode" "RevisionReason" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordRevision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecordRevision_userId_createdAt_idx" ON "RecordRevision"("userId", "createdAt");
CREATE UNIQUE INDEX "RecordRevision_recordTable_recordId_revision_key" ON "RecordRevision"("recordTable", "recordId", "revision");
ALTER TABLE "RecordRevision" ADD CONSTRAINT "RecordRevision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecordRevision" ADD CONSTRAINT "RecordRevision_note_length" CHECK ("note" IS NULL OR char_length("note") <= 500);

ALTER TABLE "MedicalCondition" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MedicalCondition" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "HealthEvent" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "HealthEvent" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "SymptomEntry" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SymptomEntry" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "CycleRecord" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CycleRecord" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "ReproductiveObservation" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ReproductiveObservation" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "Medication" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Medication" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "MedicationSchedule" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MedicationSchedule" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "MedicationDoseLog" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MedicationDoseLog" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "MedicationReaction" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MedicationReaction" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "Measurement" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Measurement" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;
ALTER TABLE "LaboratoryResult" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "lastCorrectedAt" TIMESTAMP(3), ADD COLUMN "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LaboratoryResult" ALTER COLUMN "revisionBaselineLegacy" SET DEFAULT false;

-- Measurement: modification timestamp and blood-pressure pairing.
ALTER TABLE "Measurement" ADD COLUMN "updatedAt" TIMESTAMP(3);
UPDATE "Measurement" SET "updatedAt" = "createdAt";
ALTER TABLE "Measurement" ALTER COLUMN "updatedAt" SET NOT NULL;
ALTER TABLE "Measurement" ADD COLUMN "pairingId" TEXT, ADD COLUMN "pairingReviewRequired" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "Measurement_pairingId_type_key" ON "Measurement"("pairingId", "type");

-- Legacy pairing: only unambiguous exact matches (same user and time, exactly one systolic and one
-- diastolic at that time, identical provenance, both in mmHg). Nothing is merged or deleted.
WITH bp AS (
  SELECT "id", "userId", "measuredAt", "type", "source", "verification", "inputChannel", lower(btrim("unit")) AS unit
  FROM "Measurement" WHERE "type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC')
), grouped AS (
  SELECT "userId", "measuredAt",
         count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_SYSTOLIC') AS systolic,
         count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_DIASTOLIC') AS diastolic,
         count(DISTINCT ("source", "verification", "inputChannel")) AS provenances,
         bool_and(unit = 'mmhg') AS mmhg
  FROM bp GROUP BY "userId", "measuredAt"
), eligible AS (
  SELECT "userId", "measuredAt", 'bp_' || md5("userId" || ':' || "measuredAt"::text) AS pairing
  FROM grouped WHERE systolic = 1 AND diastolic = 1 AND provenances = 1 AND mmhg
)
UPDATE "Measurement" m SET "pairingId" = e.pairing
FROM eligible e
WHERE m."userId" = e."userId" AND m."measuredAt" = e."measuredAt" AND m."type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC');

UPDATE "Measurement" SET "pairingReviewRequired" = true WHERE "type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC') AND "pairingId" IS NULL;

ALTER TABLE "Measurement"
  ADD CONSTRAINT "Measurement_pairing_blood_pressure_only" CHECK ("pairingId" IS NULL OR "type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC')),
  ADD CONSTRAINT "Measurement_review_flag_unpaired_only" CHECK (NOT "pairingReviewRequired" OR ("pairingId" IS NULL AND "type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC')));

-- New systolic/diastolic rows must belong to a pair; the pairing and the legacy review flag are
-- fixed once written (a pair is corrected or deleted as a whole, never re-paired by an update).
CREATE FUNCTION "femme_blood_pressure_insert_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."pairingId" IS DISTINCT FROM OLD."pairingId" THEN
      RAISE EXCEPTION 'A blood-pressure pairing cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."pairingReviewRequired" IS DISTINCT FROM OLD."pairingReviewRequired" THEN
      RAISE EXCEPTION 'pairingReviewRequired cannot be changed by an update' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC') AND NEW."pairingId" IS NULL
       AND NOT (OLD."pairingReviewRequired" AND NEW."type" = OLD."type") THEN
      RAISE EXCEPTION 'Blood pressure is recorded as a systolic/diastolic pair' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."type" IN ('BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC') AND NEW."pairingId" IS NULL THEN
    RAISE EXCEPTION 'Blood pressure is recorded as a systolic/diastolic pair' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."pairingReviewRequired" THEN
    RAISE EXCEPTION 'pairingReviewRequired is reserved for legacy rows' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Measurement_blood_pressure_insert_guard" BEFORE INSERT OR UPDATE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_blood_pressure_insert_guard"();

-- At commit, every pairing holds exactly one systolic and one diastolic row with the same
-- owner, time, unit and provenance (so pairs are written, corrected and deleted together).
CREATE FUNCTION "femme_blood_pressure_pair_check"() RETURNS trigger AS $$
DECLARE
  pairing text;
  rows_in_pair int;
  consistent boolean;
BEGIN
  FOREACH pairing IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'DELETE' THEN NEW."pairingId" END,
    CASE WHEN TG_OP <> 'INSERT' THEN OLD."pairingId" END
  ] LOOP
    CONTINUE WHEN pairing IS NULL;

    SELECT count(*),
           count(*) = 2
           AND count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_SYSTOLIC') = 1
           AND count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_DIASTOLIC') = 1
           AND count(DISTINCT ("userId", "measuredAt", lower(btrim("unit")), "source", "verification", "inputChannel")) = 1
      INTO rows_in_pair, consistent
    FROM "Measurement" WHERE "pairingId" = pairing;

    IF rows_in_pair > 0 AND NOT consistent THEN
      RAISE EXCEPTION 'Blood-pressure pair % must hold one systolic and one diastolic reading with the same owner, time, unit and provenance', pairing
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "Measurement_blood_pressure_pair_check"
  AFTER INSERT OR UPDATE OR DELETE ON "Measurement"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "femme_blood_pressure_pair_check"();

-- Which (actor kind, workflow) pairs an application may declare. New workflows (clinician
-- confirmation, system recalculation, reconciliation of proposals) are added here by
-- migration. IMPORT and AI are never allowed to overwrite: they create records or proposals.
-- LINKED_RECORD_REMOVED is internal to foreign-key actions and never allow-listed here.
CREATE FUNCTION "femme_revision_workflow_allowed"(actor_kind text, workflow text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN actor_kind = 'PATIENT' THEN workflow IN ('PATIENT_API')
    ELSE false
  END
$$;

CREATE FUNCTION "femme_record_revision_capture"() RETURNS trigger AS $$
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

CREATE FUNCTION "femme_record_revision_cleanup"() RETURNS trigger AS $$
BEGIN
  DELETE FROM "RecordRevision" WHERE "recordTable" = TG_TABLE_NAME AND "recordId" = OLD."id";
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- Revisions are written only by the capture trigger, are immutable, and are deleted only
-- together with their record (cleanup trigger or FK cascade). Nested trigger depth is the proof:
-- a direct statement from a client runs at depth 1.
CREATE FUNCTION "femme_record_revision_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Record revisions are written only by the revision trigger' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Record revisions are append-only and removed only with their record' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "RecordRevision_guard" BEFORE INSERT OR UPDATE OR DELETE ON "RecordRevision" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_guard"();

CREATE TRIGGER "MedicalCondition_revision_capture" BEFORE UPDATE ON "MedicalCondition" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MedicalCondition_revision_cleanup" AFTER DELETE ON "MedicalCondition" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "HealthEvent_revision_capture" BEFORE UPDATE ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "HealthEvent_revision_cleanup" AFTER DELETE ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "SymptomEntry_revision_capture" BEFORE UPDATE ON "SymptomEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "SymptomEntry_revision_cleanup" AFTER DELETE ON "SymptomEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "CycleRecord_revision_capture" BEFORE UPDATE ON "CycleRecord" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "CycleRecord_revision_cleanup" AFTER DELETE ON "CycleRecord" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "ReproductiveObservation_revision_capture" BEFORE UPDATE ON "ReproductiveObservation" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "ReproductiveObservation_revision_cleanup" AFTER DELETE ON "ReproductiveObservation" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "Medication_revision_capture" BEFORE UPDATE ON "Medication" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "Medication_revision_cleanup" AFTER DELETE ON "Medication" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "MedicationSchedule_revision_capture" BEFORE UPDATE ON "MedicationSchedule" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MedicationSchedule_revision_cleanup" AFTER DELETE ON "MedicationSchedule" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "MedicationDoseLog_revision_capture" BEFORE UPDATE ON "MedicationDoseLog" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MedicationDoseLog_revision_cleanup" AFTER DELETE ON "MedicationDoseLog" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "MedicationReaction_revision_capture" BEFORE UPDATE ON "MedicationReaction" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MedicationReaction_revision_cleanup" AFTER DELETE ON "MedicationReaction" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "Measurement_revision_capture" BEFORE UPDATE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "Measurement_revision_cleanup" AFTER DELETE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "LaboratoryResult_revision_capture" BEFORE UPDATE ON "LaboratoryResult" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "LaboratoryResult_revision_cleanup" AFTER DELETE ON "LaboratoryResult" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
