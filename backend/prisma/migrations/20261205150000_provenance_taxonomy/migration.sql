-- M2.1 Provenance & verification taxonomy (ADR-041, ADR-042).
-- * InputChannel on every health record; set only by server workflows.
-- * source/verification/inputChannel on MedicationSchedule, CyclePrediction
--   and MedicalDocument (previously without provenance).
-- * Historical channel only where the table or a link proves it
--   (predictions -> SYSTEM, documents -> DOCUMENT, lab results with a source
--   observation -> DOCUMENT); everything else -> UNRECORDED. No guessing.
-- * Provenance defaults removed: every insert states its workflow.
-- * femme_provenance_valid() mirrors src/modules/health-records/provenance.ts
--   (exhaustively compared by test); CHECK per table; guard trigger keeps
--   source and channel immutable, verification forward-only, UNRECORDED
--   historical-only, and AI-extracted lab results linked to their evidence.
-- Wrapped in a transaction (Prisma Migrate does not do this, TD-31).
-- Rollback: prisma/rollback/20261205150000_provenance_taxonomy.down.sql

BEGIN;

CREATE TYPE "InputChannel" AS ENUM ('FORM', 'QUICK_LOG', 'VOICE', 'TEXT', 'DOCUMENT', 'IMAGE', 'CONNECTED_DATA', 'SYSTEM', 'UNRECORDED');

ALTER TABLE "MedicalCondition" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "HealthEvent" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "SymptomEntry" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "CycleRecord" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "Medication" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "MedicationDoseLog" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "MedicationReaction" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "Measurement" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "ReproductiveObservation" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "LaboratoryResult" ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';

-- Evidence-based historical channel: a lab result linked to a document observation came from the document review flow.
UPDATE "LaboratoryResult" SET "inputChannel" = 'DOCUMENT' WHERE "sourceObservationId" IS NOT NULL;

-- Tables without provenance until now. Their only writers have been, respectively, the patient schedule API,
-- the prediction service (system calculations by definition) and the document upload endpoint.
ALTER TABLE "MedicationSchedule"
  ADD COLUMN "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
  ADD COLUMN "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'UNRECORDED';
ALTER TABLE "CyclePrediction"
  ADD COLUMN "source" "RecordSource" NOT NULL DEFAULT 'SYSTEM_GENERATED',
  ADD COLUMN "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE "MedicalDocument"
  ADD COLUMN "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
  ADD COLUMN "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'DOCUMENT';

-- No provenance defaults from here on.
ALTER TABLE "MedicalCondition" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "HealthEvent" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "SymptomEntry" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "CycleRecord" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "Medication" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "MedicationDoseLog" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "MedicationReaction" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "Measurement" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "ReproductiveObservation" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "MedicationSchedule" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "LaboratoryResult" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "MedicalDocument" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "CyclePrediction" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;

CREATE FUNCTION "femme_record_provenance_valid"(src "RecordSource", ver "VerificationStatus", channel "InputChannel")
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN src = 'USER_ENTERED' AND ver IN ('UNVERIFIED', 'CLINICIAN_CONFIRMED')
      THEN channel IN ('FORM', 'QUICK_LOG', 'VOICE', 'TEXT', 'UNRECORDED')
    WHEN src = 'AI_EXTRACTED' AND ver IN ('USER_CONFIRMED', 'CLINICIAN_CONFIRMED')
      THEN channel IN ('DOCUMENT', 'IMAGE', 'VOICE', 'TEXT', 'UNRECORDED')
    WHEN src = 'DEVICE_IMPORTED' AND ver IN ('UNVERIFIED', 'USER_CONFIRMED', 'CLINICIAN_CONFIRMED')
      THEN channel IN ('CONNECTED_DATA', 'UNRECORDED')
    WHEN src = 'CLINICIAN_ENTERED' AND ver = 'CLINICIAN_CONFIRMED'
      THEN channel IN ('FORM', 'UNRECORDED')
    WHEN src = 'SYSTEM_GENERATED' AND ver = 'UNVERIFIED'
      THEN channel IN ('SYSTEM', 'UNRECORDED')
    ELSE false
  END
$$;


-- Mirror of provenance.ts (ADR-041). Anything not listed is invalid.
CREATE FUNCTION "femme_provenance_valid"(kind text, src "RecordSource", ver "VerificationStatus", channel "InputChannel")
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE kind
    WHEN 'PREDICTION' THEN
      src = 'SYSTEM_GENERATED' AND ver = 'UNVERIFIED' AND channel IN ('SYSTEM', 'UNRECORDED')
    WHEN 'DOCUMENT' THEN
      (src = 'USER_ENTERED' AND ver = 'UNVERIFIED' AND channel IN ('DOCUMENT', 'UNRECORDED'))
      OR (src = 'DEVICE_IMPORTED' AND ver = 'UNVERIFIED' AND channel IN ('CONNECTED_DATA', 'UNRECORDED'))
    WHEN 'RECORD' THEN "femme_record_provenance_valid"(src, ver, channel)
    WHEN 'LAB_RESULT' THEN "femme_record_provenance_valid"(src, ver, channel)
    ELSE false
  END
$$;

-- Source and channel immutable; verification forward-only; UNRECORDED only for historical rows.
-- (Generic: references only the provenance columns every health table has.)
CREATE FUNCTION "femme_provenance_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."inputChannel" = 'UNRECORDED' THEN
      RAISE EXCEPTION 'UNRECORDED is reserved for records created before M2.1' USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW."source" IS DISTINCT FROM OLD."source" OR NEW."inputChannel" IS DISTINCT FROM OLD."inputChannel" THEN
    RAISE EXCEPTION 'Record source and input channel are immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."verification" IS DISTINCT FROM OLD."verification" AND NOT (
      (OLD."verification" = 'UNVERIFIED' AND NEW."verification" IN ('USER_CONFIRMED', 'CLINICIAN_CONFIRMED')) OR
      (OLD."verification" = 'USER_CONFIRMED' AND NEW."verification" = 'CLINICIAN_CONFIRMED')) THEN
    RAISE EXCEPTION 'Invalid verification transition % -> %', OLD."verification", NEW."verification" USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "MedicalCondition" ADD CONSTRAINT "MedicalCondition_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "HealthEvent" ADD CONSTRAINT "HealthEvent_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "SymptomEntry" ADD CONSTRAINT "SymptomEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "CycleRecord" ADD CONSTRAINT "CycleRecord_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "MedicationDoseLog" ADD CONSTRAINT "MedicationDoseLog_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "MedicationReaction" ADD CONSTRAINT "MedicationReaction_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "ReproductiveObservation" ADD CONSTRAINT "ReproductiveObservation_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "MedicationSchedule" ADD CONSTRAINT "MedicationSchedule_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_provenance_valid" CHECK ("femme_provenance_valid"('LAB_RESULT', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_provenance_valid" CHECK ("femme_provenance_valid"('DOCUMENT', "source", "verification", "inputChannel")) NOT VALID;
ALTER TABLE "CyclePrediction" ADD CONSTRAINT "CyclePrediction_provenance_valid" CHECK ("femme_provenance_valid"('PREDICTION', "source", "verification", "inputChannel")) NOT VALID;

ALTER TABLE "MedicalCondition" VALIDATE CONSTRAINT "MedicalCondition_provenance_valid";
ALTER TABLE "HealthEvent" VALIDATE CONSTRAINT "HealthEvent_provenance_valid";
ALTER TABLE "SymptomEntry" VALIDATE CONSTRAINT "SymptomEntry_provenance_valid";
ALTER TABLE "CycleRecord" VALIDATE CONSTRAINT "CycleRecord_provenance_valid";
ALTER TABLE "Medication" VALIDATE CONSTRAINT "Medication_provenance_valid";
ALTER TABLE "MedicationDoseLog" VALIDATE CONSTRAINT "MedicationDoseLog_provenance_valid";
ALTER TABLE "MedicationReaction" VALIDATE CONSTRAINT "MedicationReaction_provenance_valid";
ALTER TABLE "Measurement" VALIDATE CONSTRAINT "Measurement_provenance_valid";
ALTER TABLE "ReproductiveObservation" VALIDATE CONSTRAINT "ReproductiveObservation_provenance_valid";
ALTER TABLE "MedicationSchedule" VALIDATE CONSTRAINT "MedicationSchedule_provenance_valid";
ALTER TABLE "LaboratoryResult" VALIDATE CONSTRAINT "LaboratoryResult_provenance_valid";
ALTER TABLE "MedicalDocument" VALIDATE CONSTRAINT "MedicalDocument_provenance_valid";
ALTER TABLE "CyclePrediction" VALIDATE CONSTRAINT "CyclePrediction_provenance_valid";

CREATE TRIGGER "MedicalCondition_provenance_guard" BEFORE INSERT OR UPDATE ON "MedicalCondition" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "HealthEvent_provenance_guard" BEFORE INSERT OR UPDATE ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "SymptomEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "SymptomEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "CycleRecord_provenance_guard" BEFORE INSERT OR UPDATE ON "CycleRecord" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "Medication_provenance_guard" BEFORE INSERT OR UPDATE ON "Medication" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MedicationDoseLog_provenance_guard" BEFORE INSERT OR UPDATE ON "MedicationDoseLog" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MedicationReaction_provenance_guard" BEFORE INSERT OR UPDATE ON "MedicationReaction" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "Measurement_provenance_guard" BEFORE INSERT OR UPDATE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "ReproductiveObservation_provenance_guard" BEFORE INSERT OR UPDATE ON "ReproductiveObservation" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MedicationSchedule_provenance_guard" BEFORE INSERT OR UPDATE ON "MedicationSchedule" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "LaboratoryResult_provenance_guard" BEFORE INSERT OR UPDATE ON "LaboratoryResult" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MedicalDocument_provenance_guard" BEFORE INSERT OR UPDATE ON "MedicalDocument" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "CyclePrediction_provenance_guard" BEFORE INSERT OR UPDATE ON "CyclePrediction" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

-- AI-extracted lab results must be created with their document evidence links. Insert-only:
-- the links use ON DELETE SET NULL, so a later document deletion (M2.7, DD-056) is not blocked here.
CREATE FUNCTION "femme_lab_result_evidence_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."source" = 'AI_EXTRACTED' AND (NEW."sourceDocumentId" IS NULL OR NEW."sourceObservationId" IS NULL) THEN
    RAISE EXCEPTION 'AI-extracted lab results must link their source document and observation' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "LaboratoryResult_evidence_guard" BEFORE INSERT ON "LaboratoryResult" FOR EACH ROW EXECUTE FUNCTION "femme_lab_result_evidence_guard"();

COMMIT;
