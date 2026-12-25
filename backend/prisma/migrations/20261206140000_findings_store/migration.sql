-- M7.1 Findings and evidence store with recalculation (INT-020, OPS-030, HDF-022, GOV-029,
-- GOV-033, CXI-046, FND-033, OPS-026; plan D1 to D14, frozen 2026-12-06).
-- Additive: new enums, tables, functions and triggers. Triggers are attached to the
-- health-record tables only to mark dependent findings stale; no existing column or behaviour
-- changes. Every rule below ships in this first migration (lessons of the M3.1 and M3.3 audits).
-- No analysis is registered and nothing is seeded (plan D1).
BEGIN;

-- CreateEnum
CREATE TYPE "FindingContentClass" AS ENUM ('VALIDATED_CALCULATION', 'ANALYTICAL_OBSERVATION');
CREATE TYPE "FindingOutcome" AS ENUM ('RESULT', 'INSUFFICIENT_DATA');
CREATE TYPE "FindingStatus" AS ENUM ('CURRENT', 'STALE', 'SUPERSEDED');
CREATE TYPE "OutboxEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'DEAD');

-- CreateTable
CREATE TABLE "Finding" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "analysisKey" VARCHAR(96) NOT NULL,
    "analysisVersion" INTEGER NOT NULL,
    "findingType" VARCHAR(96) NOT NULL,
    "subjectKey" VARCHAR(200) NOT NULL DEFAULT '',
    "contentClass" "FindingContentClass" NOT NULL,
    "outcome" "FindingOutcome" NOT NULL,
    "insufficientReasons" TEXT[],
    "result" JSONB,
    "dataQuality" JSONB NOT NULL,
    "missingInformation" TEXT[],
    "limitations" TEXT[],
    "uncertainty" JSONB NOT NULL,
    "source" "RecordSource" NOT NULL DEFAULT 'SYSTEM_GENERATED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "inputChannel" "InputChannel" NOT NULL DEFAULT 'SYSTEM',
    "inputHash" CHAR(64) NOT NULL,
    "declaredInputs" INTEGER NOT NULL,
    "declaredPins" INTEGER NOT NULL,
    "consentPurpose" VARCHAR(64) NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "FindingStatus" NOT NULL DEFAULT 'CURRENT',
    "staleSince" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "supersededById" TEXT,

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingInput" (
    "id" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "recordTable" VARCHAR(64) NOT NULL,
    "recordId" TEXT,
    "wholeTable" BOOLEAN NOT NULL,
    "recordRevision" INTEGER,
    "observedFingerprint" CHAR(32),

    CONSTRAINT "FindingInput_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingRulePin" (
    "id" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "ruleVersionId" TEXT NOT NULL,

    CONSTRAINT "FindingRulePin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "dedupeKey" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxEventStatus" NOT NULL DEFAULT 'PENDING',
    "correlationId" VARCHAR(128),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockToken" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "lastError" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Finding_userId_status_computedAt_idx" ON "Finding"("userId", "status", "computedAt");
CREATE INDEX "Finding_userId_analysisKey_findingType_subjectKey_idx" ON "Finding"("userId", "analysisKey", "findingType", "subjectKey");
CREATE INDEX "Finding_supersededById_idx" ON "Finding"("supersededById");
CREATE INDEX "FindingInput_userId_recordTable_recordId_idx" ON "FindingInput"("userId", "recordTable", "recordId");
CREATE UNIQUE INDEX "FindingInput_findingId_recordTable_recordId_key" ON "FindingInput"("findingId", "recordTable", "recordId");
CREATE INDEX "FindingRulePin_ruleVersionId_idx" ON "FindingRulePin"("ruleVersionId");
CREATE UNIQUE INDEX "FindingRulePin_findingId_ruleVersionId_key" ON "FindingRulePin"("findingId", "ruleVersionId");
CREATE INDEX "OutboxEvent_status_availableAt_createdAt_idx" ON "OutboxEvent"("status", "availableAt", "createdAt");
CREATE INDEX "OutboxEvent_status_lockedAt_idx" ON "OutboxEvent"("status", "lockedAt");
CREATE UNIQUE INDEX "OutboxEvent_type_dedupeKey_key" ON "OutboxEvent"("type", "dedupeKey");

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingInput" ADD CONSTRAINT "FindingInput_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingInput" ADD CONSTRAINT "FindingInput_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingRulePin" ADD CONSTRAINT "FindingRulePin_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingRulePin" ADD CONSTRAINT "FindingRulePin_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Controlled lists
-- ---------------------------------------------------------------------------

-- The record tables whose changes mark findings stale. A finding may depend only on these
-- (conformance test: every HEALTH_RECORD table of the registry is here or explicitly excluded).
CREATE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;

-- Health-record tables that are not corrected through revisions: changes are detected by content.
CREATE FUNCTION "femme_finding_unrevisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['MedicalDocument','ProfileSectionAssertion']::text[];
$$ LANGUAGE sql IMMUTABLE;

-- Findings carry identifiers only in payloads and keys (never health data).
CREATE FUNCTION "femme_outbox_payload_is_ids"(p jsonb) RETURNS boolean AS $$
  SELECT CASE
    WHEN jsonb_typeof(p) <> 'object' THEN false
    ELSE (SELECT count(*) FROM jsonb_object_keys(p)) BETWEEN 1 AND 10
         AND NOT EXISTS (
           SELECT 1 FROM jsonb_each(p) e
           WHERE e.key !~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'
              OR jsonb_typeof(e.value) <> 'string'
              OR (e.value #>> '{}') !~ '^[A-Za-z0-9_.:@-]{1,200}$')
  END;
$$ LANGUAGE sql IMMUTABLE;

-- ---------------------------------------------------------------------------
-- Check constraints
-- ---------------------------------------------------------------------------

ALTER TABLE "Finding"
  ADD CONSTRAINT "Finding_analysisKey_format" CHECK ("analysisKey" ~ '^[a-z][a-z0-9-]{0,95}$'),
  ADD CONSTRAINT "Finding_findingType_format" CHECK ("findingType" ~ '^[a-z][a-z0-9-]{0,95}$'),
  ADD CONSTRAINT "Finding_subjectKey_format" CHECK ("subjectKey" ~ '^[A-Za-z0-9_.:@/-]{0,200}$'),
  ADD CONSTRAINT "Finding_analysisVersion_range" CHECK ("analysisVersion" >= 1),
  ADD CONSTRAINT "Finding_consentPurpose_format" CHECK ("consentPurpose" ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  ADD CONSTRAINT "Finding_inputHash_format" CHECK ("inputHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "Finding_declared_range" CHECK ("declaredInputs" BETWEEN 0 AND 500 AND "declaredPins" BETWEEN 0 AND 50),
  ADD CONSTRAINT "Finding_class_allowed" CHECK ("contentClass" IN ('VALIDATED_CALCULATION', 'ANALYTICAL_OBSERVATION')),
  ADD CONSTRAINT "Finding_lists_present" CHECK ("insufficientReasons" IS NOT NULL AND "missingInformation" IS NOT NULL AND "limitations" IS NOT NULL),
  ADD CONSTRAINT "Finding_lists_size" CHECK (
    cardinality("insufficientReasons") <= 10 AND cardinality("missingInformation") <= 100 AND cardinality("limitations") <= 100
    AND char_length(array_to_string("missingInformation", E'\n')) <= 20000
    AND char_length(array_to_string("limitations", E'\n')) <= 20000),
  ADD CONSTRAINT "Finding_reasons_controlled" CHECK ("insufficientReasons" <@ ARRAY[
    'NOT_ENOUGH_RECORDS', 'MISSING_REQUIRED_INPUT', 'DATA_QUALITY_TOO_LOW', 'TIME_WINDOW_TOO_SHORT', 'RULE_NOT_APPLICABLE']::text[]),
  ADD CONSTRAINT "Finding_outcome_shape" CHECK (
    ("outcome" = 'RESULT' AND "result" IS NOT NULL AND jsonb_typeof("result") = 'object' AND cardinality("insufficientReasons") = 0)
    OR ("outcome" = 'INSUFFICIENT_DATA' AND "result" IS NULL AND cardinality("insufficientReasons") >= 1)),
  ADD CONSTRAINT "Finding_json_shape" CHECK (jsonb_typeof("dataQuality") = 'object' AND jsonb_typeof("uncertainty") = 'object'),
  ADD CONSTRAINT "Finding_json_size" CHECK (
    ("result" IS NULL OR octet_length("result"::text) <= 65536)
    AND octet_length("dataQuality"::text) <= 16384 AND octet_length("uncertainty"::text) <= 8192),
  ADD CONSTRAINT "Finding_provenance_fixed" CHECK ("source" = 'SYSTEM_GENERATED' AND "verification" = 'UNVERIFIED' AND "inputChannel" = 'SYSTEM'),
  ADD CONSTRAINT "Finding_status_shape" CHECK (
    ("status" = 'CURRENT' AND "staleSince" IS NULL AND "supersededAt" IS NULL AND "supersededById" IS NULL)
    OR ("status" = 'STALE' AND "staleSince" IS NOT NULL AND "supersededAt" IS NULL AND "supersededById" IS NULL)
    OR ("status" = 'SUPERSEDED' AND "supersededAt" IS NOT NULL AND "supersededById" IS NOT NULL)),
  ADD CONSTRAINT "Finding_not_self_superseded" CHECK ("supersededById" IS NULL OR "supersededById" <> "id");

ALTER TABLE "FindingInput"
  ADD CONSTRAINT "FindingInput_table_covered" CHECK (
    "recordTable" = ANY ("femme_finding_revisioned_tables"()) OR "recordTable" = ANY ("femme_finding_unrevisioned_tables"())),
  ADD CONSTRAINT "FindingInput_form" CHECK (
    ("wholeTable" AND "recordId" IS NULL AND "recordRevision" IS NULL AND "observedFingerprint" IS NOT NULL)
    OR (NOT "wholeTable" AND "recordId" IS NOT NULL AND btrim("recordId") <> ''
        AND (("recordTable" = ANY ("femme_finding_revisioned_tables"()) AND COALESCE("recordRevision" >= 1, false) AND "observedFingerprint" IS NULL)
          OR ("recordTable" = ANY ("femme_finding_unrevisioned_tables"()) AND "recordRevision" IS NULL AND "observedFingerprint" IS NOT NULL)))),
  ADD CONSTRAINT "FindingInput_fingerprint_format" CHECK ("observedFingerprint" IS NULL OR "observedFingerprint" ~ '^[0-9a-f]{32}$');

ALTER TABLE "OutboxEvent"
  ADD CONSTRAINT "OutboxEvent_type_format" CHECK ("type" ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  ADD CONSTRAINT "OutboxEvent_dedupeKey_format" CHECK ("dedupeKey" ~ '^[A-Za-z0-9_.:@-]{1,200}$'),
  ADD CONSTRAINT "OutboxEvent_payload_ids_only" CHECK ("femme_outbox_payload_is_ids"("payload")),
  ADD CONSTRAINT "OutboxEvent_attempts_range" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "OutboxEvent_lease_shape" CHECK (
    ("status" = 'PROCESSING' AND "lockedAt" IS NOT NULL AND "lockToken" IS NOT NULL)
    OR ("status" <> 'PROCESSING' AND "lockedAt" IS NULL AND "lockToken" IS NULL)),
  ADD CONSTRAINT "OutboxEvent_delivered_shape" CHECK (("status" = 'DELIVERED') = ("deliveredAt" IS NOT NULL));

-- ---------------------------------------------------------------------------
-- Finding rules (plan §3.2)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "femme_finding_guard"() RETURNS trigger AS $$
DECLARE
  successor "Finding"%ROWTYPE;
  frozen text[] := ARRAY['status', 'staleSince', 'supersededAt', 'supersededById'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'CURRENT' THEN
      RAISE EXCEPTION 'A finding is created CURRENT' USING ERRCODE = 'check_violation';
    END IF;
    -- A client cannot backdate or postdate a calculation. The real clock, not the transaction start:
    -- writers of one slot are ordered by the slot lock taken after the start, and the supersession
    -- guard needs time to follow that order (probe finding F1).
    NEW."computedAt" := clock_timestamp();
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Only the data-rights executor (erasure setting) or the deletion of the owner may remove a finding.
    IF current_setting('femme.finding_erasure', true) = 'on'
       OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = OLD."userId") THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Findings are removed only by erasure or retention, never directly' USING ERRCODE = 'check_violation';
  END IF;

  -- UPDATE: the content is immutable; only the status fields move.
  IF (to_jsonb(NEW) - frozen) IS DISTINCT FROM (to_jsonb(OLD) - frozen) THEN
    RAISE EXCEPTION 'A finding''s content is immutable; recalculation creates a new finding' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" = NEW."status" THEN
    IF NEW."staleSince" IS DISTINCT FROM OLD."staleSince"
       OR NEW."supersededAt" IS DISTINCT FROM OLD."supersededAt"
       OR NEW."supersededById" IS DISTINCT FROM OLD."supersededById" THEN
      RAISE EXCEPTION 'A finding''s status fields change only with its status' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT (
       (OLD."status" = 'CURRENT' AND NEW."status" IN ('STALE', 'SUPERSEDED'))
    OR (OLD."status" = 'STALE' AND NEW."status" = 'SUPERSEDED')) THEN
    RAISE EXCEPTION 'A finding''s status moves forward only: % to % is not allowed', OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" = 'STALE' THEN
    NEW."staleSince" := now();
    RETURN NEW;
  END IF;

  -- SUPERSEDED: by a newer finding of the same user, analysis, type and subject.
  IF NEW."staleSince" IS DISTINCT FROM OLD."staleSince" THEN
    RAISE EXCEPTION 'staleSince is fixed once set' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO successor FROM "Finding" WHERE "id" = NEW."supersededById";
  IF NOT FOUND
     OR successor."userId" <> OLD."userId"
     OR successor."analysisKey" <> OLD."analysisKey"
     OR successor."findingType" <> OLD."findingType"
     OR successor."subjectKey" <> OLD."subjectKey"
     OR successor."id" = OLD."id"
     OR successor."computedAt" < OLD."computedAt" THEN
    RAISE EXCEPTION 'A finding is superseded only by a newer finding of the same user, analysis, type and subject'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW."supersededAt" := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Finding_guard" BEFORE INSERT OR UPDATE OR DELETE ON "Finding"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_guard"();

-- A finding's inputs and pins are written with it and never change (they are sealed once the
-- declared counts are reached; the commit check below rejects a finding that does not reach them).
CREATE FUNCTION "femme_finding_input_guard"() RETURNS trigger AS $$
DECLARE
  parent "Finding"%ROWTYPE;
  existing integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A finding''s inputs never change' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "Finding" WHERE "id" = OLD."findingId") THEN
      RAISE EXCEPTION 'A finding''s inputs are removed only with the finding' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO parent FROM "Finding" WHERE "id" = NEW."findingId";
  IF NOT FOUND OR parent."userId" <> NEW."userId" THEN
    RAISE EXCEPTION 'A finding input belongs to its finding''s owner' USING ERRCODE = 'check_violation';
  END IF;
  IF parent."status" <> 'CURRENT' THEN
    RAISE EXCEPTION 'Inputs are written only while the finding is created' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO existing FROM "FindingInput" WHERE "findingId" = NEW."findingId";
  IF existing >= parent."declaredInputs" THEN
    RAISE EXCEPTION 'The finding declared % inputs and they are all written', parent."declaredInputs" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."wholeTable" AND EXISTS (
       SELECT 1 FROM "FindingInput" WHERE "findingId" = NEW."findingId" AND "recordTable" = NEW."recordTable" AND "wholeTable") THEN
    RAISE EXCEPTION 'An aggregate dependency is recorded once per table' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FindingInput_guard" BEFORE INSERT OR UPDATE OR DELETE ON "FindingInput"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_input_guard"();

-- A pin must name an APPROVED rule version (no draft, no retired rule drives a new finding) and
-- is indexed in the M3.3 usage index (GOV-034) as an analysis consumer.
CREATE FUNCTION "femme_finding_pin_guard"() RETURNS trigger AS $$
DECLARE
  parent "Finding"%ROWTYPE;
  version_status "RuleVersionStatus";
  existing integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A finding''s rule pins never change' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "Finding" WHERE "id" = OLD."findingId") THEN
      RAISE EXCEPTION 'A finding''s rule pins are removed only with the finding' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO parent FROM "Finding" WHERE "id" = NEW."findingId";
  IF NOT FOUND OR parent."status" <> 'CURRENT' THEN
    RAISE EXCEPTION 'Rule pins are written only while the finding is created' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO existing FROM "FindingRulePin" WHERE "findingId" = NEW."findingId";
  IF existing >= parent."declaredPins" THEN
    RAISE EXCEPTION 'The finding declared % rule pins and they are all written', parent."declaredPins" USING ERRCODE = 'check_violation';
  END IF;
  SELECT "status" INTO version_status FROM "RuleVersion" WHERE "id" = NEW."ruleVersionId";
  IF version_status IS DISTINCT FROM 'APPROVED' THEN
    RAISE EXCEPTION 'Only an approved rule version can drive a finding' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO "RuleUsage" ("id", "ruleVersionId", "consumerType", "consumerRef")
  VALUES ('ru_' || replace(gen_random_uuid()::text, '-', ''), NEW."ruleVersionId", 'FINDING',
          'analysis:' || parent."analysisKey" || '@' || parent."analysisVersion")
  ON CONFLICT ("ruleVersionId", "consumerType", "consumerRef") DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FindingRulePin_guard" BEFORE INSERT OR UPDATE OR DELETE ON "FindingRulePin"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_pin_guard"();

-- ---------------------------------------------------------------------------
-- Fingerprints (used by the writer to record what it read, and by the commit check)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "femme_finding_table_fingerprint"(p_user text, p_table text) RETURNS text AS $$
DECLARE
  result text;
BEGIN
  IF NOT (p_table = ANY ("femme_finding_revisioned_tables"()) OR p_table = ANY ("femme_finding_unrevisioned_tables"())) THEN
    RAISE EXCEPTION 'Not a finding-input table: %', p_table USING ERRCODE = 'check_violation';
  END IF;
  EXECUTE format('SELECT md5(coalesce(string_agg(to_jsonb(t)::text, '','' ORDER BY t."id"), '''')) FROM %I t WHERE t."userId" = $1', p_table)
    INTO result USING p_user;
  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE FUNCTION "femme_finding_record_fingerprint"(p_user text, p_table text, p_id text) RETURNS text AS $$
DECLARE
  result text;
BEGIN
  IF NOT (p_table = ANY ("femme_finding_revisioned_tables"()) OR p_table = ANY ("femme_finding_unrevisioned_tables"())) THEN
    RAISE EXCEPTION 'Not a finding-input table: %', p_table USING ERRCODE = 'check_violation';
  END IF;
  EXECUTE format('SELECT md5(to_jsonb(t)::text) FROM %I t WHERE t."userId" = $1 AND t."id" = $2', p_table)
    INTO result USING p_user, p_id;
  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE;

-- ---------------------------------------------------------------------------
-- Commit check: a finding exists only if it is complete and its inputs are still what it read
-- ---------------------------------------------------------------------------

CREATE FUNCTION "femme_finding_commit_check"() RETURNS trigger AS $$
DECLARE
  f "Finding"%ROWTYPE;
  n_inputs integer;
  n_pins integer;
  live integer;
  r record;
  actual_revision integer;
  actual_fingerprint text;
BEGIN
  SELECT * INTO f FROM "Finding" WHERE "id" = NEW."id";
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*) INTO n_inputs FROM "FindingInput" WHERE "findingId" = f."id";
  SELECT count(*) INTO n_pins FROM "FindingRulePin" WHERE "findingId" = f."id";
  IF n_inputs <> f."declaredInputs" OR n_pins <> f."declaredPins" THEN
    RAISE EXCEPTION 'A finding is committed with all its declared inputs (%) and rule pins (%); it has % and %',
      f."declaredInputs", f."declaredPins", n_inputs, n_pins USING ERRCODE = 'check_violation';
  END IF;

  -- One live (current or stale) finding per user, analysis, type and subject. Concurrent
  -- writers of the same slot are serialised by this lock; the second sees the first's commit.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'finding-slot:' || f."userId" || ':' || f."analysisKey" || ':' || f."findingType" || ':' || f."subjectKey", 0));
  SELECT count(*) INTO live FROM "Finding"
  WHERE "userId" = f."userId" AND "analysisKey" = f."analysisKey" AND "findingType" = f."findingType"
    AND "subjectKey" = f."subjectKey" AND "status" <> 'SUPERSEDED';
  IF live > 1 THEN
    RAISE EXCEPTION 'Another live finding exists for this analysis; supersede it in the same transaction'
      USING ERRCODE = 'check_violation';
  END IF;

  -- The inputs must still be exactly what the analysis read. Locks stop a concurrent correction
  -- from committing between this check and the commit; its staleness trigger then finds this
  -- finding. A changed input raises a serialization failure: the writer re-reads and retries.
  FOR r IN SELECT * FROM "FindingInput" WHERE "findingId" = f."id" ORDER BY "recordTable", "recordId" NULLS FIRST LOOP
    IF r."wholeTable" THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('finding-table:' || f."userId" || ':' || r."recordTable", 0));
      EXECUTE format('SELECT 1 FROM %I WHERE "userId" = $1 FOR SHARE', r."recordTable") USING f."userId";
      actual_fingerprint := "femme_finding_table_fingerprint"(f."userId", r."recordTable");
      IF actual_fingerprint IS DISTINCT FROM r."observedFingerprint" THEN
        RAISE EXCEPTION 'The records this finding read changed during the calculation' USING ERRCODE = 'serialization_failure';
      END IF;
    ELSIF r."recordRevision" IS NOT NULL THEN
      EXECUTE format('SELECT "revision" FROM %I WHERE "id" = $1 AND "userId" = $2 FOR SHARE', r."recordTable")
        INTO actual_revision USING r."recordId", f."userId";
      IF actual_revision IS NULL OR actual_revision <> r."recordRevision" THEN
        RAISE EXCEPTION 'A record this finding read changed or was removed during the calculation' USING ERRCODE = 'serialization_failure';
      END IF;
    ELSE
      EXECUTE format('SELECT 1 FROM %I WHERE "id" = $1 AND "userId" = $2 FOR SHARE', r."recordTable") USING r."recordId", f."userId";
      actual_fingerprint := "femme_finding_record_fingerprint"(f."userId", r."recordTable", r."recordId");
      IF actual_fingerprint IS DISTINCT FROM r."observedFingerprint" THEN
        RAISE EXCEPTION 'A record this finding read changed or was removed during the calculation' USING ERRCODE = 'serialization_failure';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Finding_commit_check" AFTER INSERT ON "Finding"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "femme_finding_commit_check"();

-- ---------------------------------------------------------------------------
-- Staleness (OPS-030, HDF-022): atomic with the change that caused it
-- ---------------------------------------------------------------------------

CREATE FUNCTION "femme_finding_mark_stale"(p_user text, p_table text, p_record text) RETURNS void AS $$
BEGIN
  WITH hit AS (
    SELECT DISTINCT fi."findingId" AS id FROM "FindingInput" fi
    WHERE fi."userId" = p_user AND fi."recordTable" = p_table
      AND (fi."wholeTable" OR fi."recordId" = p_record)
  ), marked AS (
    UPDATE "Finding" f SET "status" = 'STALE'
    WHERE f."id" IN (SELECT id FROM hit) AND f."status" = 'CURRENT'
    RETURNING f."id"
  )
  INSERT INTO "OutboxEvent" ("id", "type", "dedupeKey", "payload", "updatedAt")
  SELECT 'obx_' || replace(gen_random_uuid()::text, '-', ''), 'finding.stale', marked."id",
         jsonb_build_object('findingId', marked."id"), now()
  FROM marked WHERE EXISTS (SELECT 1 FROM "User" WHERE "id" = p_user)
  ON CONFLICT ("type", "dedupeKey") DO NOTHING;
END;
$$ LANGUAGE plpgsql;

-- A correction writes a revision (the existing capture trigger); the revision marks dependants stale.
CREATE FUNCTION "femme_finding_stale_on_revision"() RETURNS trigger AS $$
BEGIN
  IF NEW."snapshotKind" = 'PRIOR_STATE' THEN
    PERFORM "femme_finding_mark_stale"(NEW."userId", NEW."recordTable", NEW."recordId");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "RecordRevision_finding_stale" AFTER INSERT ON "RecordRevision"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_revision"();

-- New or removed records change what an aggregate dependency read. A shared advisory lock
-- orders these against a finding being written (the writer takes the exclusive lock).
CREATE FUNCTION "femme_finding_stale_on_change"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'updatedAt') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updatedAt') THEN
      RETURN NULL;
    END IF;
    PERFORM "femme_finding_mark_stale"(NEW."userId", TG_TABLE_NAME, NEW."id");
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('finding-table:' || OLD."userId" || ':' || TG_TABLE_NAME, 0));
    PERFORM "femme_finding_mark_stale"(OLD."userId", TG_TABLE_NAME, OLD."id");
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('finding-table:' || NEW."userId" || ':' || TG_TABLE_NAME, 0));
  PERFORM "femme_finding_mark_stale"(NEW."userId", TG_TABLE_NAME, NEW."id");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY "femme_finding_revisioned_tables"() LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"()',
                   t || '_finding_stale', t);
  END LOOP;
  FOREACH t IN ARRAY "femme_finding_unrevisioned_tables"() LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"()',
                   t || '_finding_stale', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Generic outbox rules (TD-22)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "femme_outbox_event_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING' OR NEW."attempts" <> 0 OR NEW."deliveredAt" IS NOT NULL THEN
      RAISE EXCEPTION 'An outbox event is created pending' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD."status" NOT IN ('DELIVERED', 'DEAD') THEN
      RAISE EXCEPTION 'Only a delivered or dead event can be removed' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW."id" <> OLD."id" OR NEW."type" <> OLD."type" OR NEW."dedupeKey" <> OLD."dedupeKey"
     OR NEW."payload" <> OLD."payload" OR NEW."correlationId" IS DISTINCT FROM OLD."correlationId"
     OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'An outbox event''s identity and payload never change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."attempts" < OLD."attempts" THEN
    RAISE EXCEPTION 'Attempts never decrease' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('DELIVERED', 'DEAD') AND NEW."status" <> OLD."status" THEN
    RAISE EXCEPTION 'A delivered or dead event is final' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" <> NEW."status" AND NOT (
       (OLD."status" = 'PENDING' AND NEW."status" IN ('PROCESSING', 'DEAD'))
    OR (OLD."status" = 'PROCESSING' AND NEW."status" IN ('PENDING', 'DELIVERED', 'DEAD'))) THEN
    RAISE EXCEPTION 'Outbox status move % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('DELIVERED', 'DEAD') AND (to_jsonb(NEW) - 'updatedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'updatedAt') THEN
    RAISE EXCEPTION 'A delivered or dead event is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OutboxEvent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OutboxEvent"
  FOR EACH ROW EXECUTE FUNCTION "femme_outbox_event_guard"();

COMMIT;
