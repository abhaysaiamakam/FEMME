-- M2.4 stage C (HDF-053, plan §3.3 to §3.5): "same thing". Additive: one nullable column on four record tables (the
-- record that counts instead), one nullable column on the decision log, guards. No existing row is changed.
-- The link sits on the record itself, so setting aside and restoring are revisions like any other change (ADR-043).
-- Rollback: prisma/rollback/20261208110000_duplicate_set_aside.down.sql

BEGIN;

ALTER TABLE "CycleRecord" ADD COLUMN "duplicateOfId" TEXT;
ALTER TABLE "SymptomEntry" ADD COLUMN "duplicateOfId" TEXT;
ALTER TABLE "Measurement" ADD COLUMN "duplicateOfId" TEXT;
ALTER TABLE "LaboratoryResult" ADD COLUMN "duplicateOfId" TEXT;

-- Deleting the kept record restores the other: the database clears the link and records a system revision.
ALTER TABLE "CycleRecord" ADD CONSTRAINT "CycleRecord_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "CycleRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SymptomEntry" ADD CONSTRAINT "SymptomEntry_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "SymptomEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "Measurement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_duplicateOfId_fkey" FOREIGN KEY ("duplicateOfId") REFERENCES "LaboratoryResult"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "CycleRecord_set_aside_idx" ON "CycleRecord"("duplicateOfId") WHERE "duplicateOfId" IS NOT NULL;
CREATE INDEX "SymptomEntry_set_aside_idx" ON "SymptomEntry"("duplicateOfId") WHERE "duplicateOfId" IS NOT NULL;
CREATE INDEX "Measurement_set_aside_idx" ON "Measurement"("duplicateOfId") WHERE "duplicateOfId" IS NOT NULL;
CREATE INDEX "LaboratoryResult_set_aside_idx" ON "LaboratoryResult"("duplicateOfId") WHERE "duplicateOfId" IS NOT NULL;

-- What the database itself holds: a record starts counted; it points only to another counted record of the same owner
-- (and reading type); no chains; and while set aside nothing about it is edited (D11).
CREATE FUNCTION "femme_set_aside_guard"() RETURNS trigger AS $$
DECLARE
  internal text[] := ARRAY['updatedAt', 'revision', 'lastCorrectedAt', 'revisionBaselineLegacy', 'duplicateOfId'];
  target jsonb;
  pointed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."duplicateOfId" IS NOT NULL THEN
      RAISE EXCEPTION 'A record cannot be created set aside' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- A foreign-key action (a linked document or condition was deleted) may still clear its link.
  IF pg_trigger_depth() = 1 AND (OLD."duplicateOfId" IS NOT NULL OR NEW."duplicateOfId" IS NOT NULL)
     AND (to_jsonb(NEW) - internal) IS DISTINCT FROM (to_jsonb(OLD) - internal) THEN
    RAISE EXCEPTION 'A set-aside record is not edited until it is restored' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."duplicateOfId" IS NULL OR NEW."duplicateOfId" IS NOT DISTINCT FROM OLD."duplicateOfId" THEN
    RETURN NEW;
  END IF;
  IF OLD."duplicateOfId" IS NOT NULL OR NEW."duplicateOfId" = NEW."id" THEN
    RAISE EXCEPTION 'A record is set aside for one other record, once' USING ERRCODE = 'check_violation';
  END IF;

  EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE t."id" = $1 FOR UPDATE', TG_TABLE_NAME) INTO target USING NEW."duplicateOfId";
  IF target IS NULL OR target->>'userId' IS DISTINCT FROM NEW."userId" OR target->>'duplicateOfId' IS NOT NULL
     OR target->>'type' IS DISTINCT FROM to_jsonb(NEW)->>'type' THEN
    RAISE EXCEPTION 'The record to keep must be a counted record of the same owner and kind' USING ERRCODE = 'check_violation';
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE "duplicateOfId" = $1)', TG_TABLE_NAME) INTO pointed USING NEW."id";
  IF pointed THEN
    RAISE EXCEPTION 'A record that another is set aside for cannot itself be set aside' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Both readings of a blood pressure move together, to the two readings of one other pair.
CREATE FUNCTION "femme_set_aside_pair_check"() RETURNS trigger AS $$
DECLARE
  consistent boolean;
BEGIN
  IF NEW."pairingId" IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT count(*) = 0
      OR (count(DISTINCT (m."duplicateOfId" IS NULL)) = 1
          AND (bool_and(m."duplicateOfId" IS NULL) OR (count(k."pairingId") = count(*) AND count(DISTINCT k."pairingId") = 1)))
    INTO consistent
  FROM "Measurement" m LEFT JOIN "Measurement" k ON k."id" = m."duplicateOfId"
  WHERE m."pairingId" = NEW."pairingId";
  IF NOT consistent THEN
    RAISE EXCEPTION 'Both readings of a blood pressure are set aside together' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "Measurement_set_aside_pair_check" AFTER UPDATE ON "Measurement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "femme_set_aside_pair_check"();

-- Findings that read the record become stale on set aside and on restore. Stated here, so that it does not depend on
-- which kind of revision snapshot the change happens to write.
CREATE FUNCTION "femme_set_aside_stale"() RETURNS trigger AS $$
BEGIN
  IF NEW."duplicateOfId" IS DISTINCT FROM OLD."duplicateOfId" THEN
    PERFORM "femme_finding_mark_stale"(NEW."userId", TG_TABLE_NAME, NEW."id");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['CycleRecord', 'SymptomEntry', 'Measurement', 'LaboratoryResult'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION "femme_set_aside_guard"()', t || '_set_aside_guard', t);
    EXECUTE format('CREATE TRIGGER %I AFTER UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION "femme_set_aside_stale"()', t || '_set_aside_stale', t);
  END LOOP;
END;
$$;

-- IF NOT EXISTS: the rollback keeps this column, because the log never loses what she chose.
ALTER TABLE "DuplicateDecision" ADD COLUMN IF NOT EXISTS "keptId" TEXT;
ALTER TABLE "DuplicateDecision" DROP CONSTRAINT "DuplicateDecision_choice_available";
ALTER TABLE "DuplicateDecision" ADD CONSTRAINT "DuplicateDecision_choice_available" CHECK (
  ("choice" = 'KEEP_BOTH' AND "keptId" IS NULL)
  OR ("choice" IN ('SAME_THING', 'DISCARD_IMPORT') AND "keptId" IS NOT NULL AND "keptId" IN ("firstId", "secondId")
      AND "recordType" IN ('PERIOD', 'SYMPTOM', 'MEASUREMENT', 'LABORATORY_RESULT'))
);

COMMIT;
