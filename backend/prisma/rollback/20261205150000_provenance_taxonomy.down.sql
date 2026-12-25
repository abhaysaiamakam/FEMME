-- Rollback for 20261205150000_provenance_taxonomy (M2.1).
-- Removes the input channel and the provenance added to MedicationSchedule,
-- CyclePrediction and MedicalDocument, and restores the previous provenance
-- defaults. Run with the previous application version, in one transaction.
--
-- Refuses (and changes nothing) once any record carries a channel recorded
-- by a live workflow that cannot be re-derived (FORM, QUICK_LOG, VOICE,
-- TEXT, IMAGE, CONNECTED_DATA): dropping it would destroy provenance
-- evidence. SYSTEM/DOCUMENT/UNRECORDED channels follow from table semantics
-- or links and are re-derived by re-applying the migration.
BEGIN;

DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['MedicalCondition','HealthEvent','SymptomEntry','CycleRecord','Medication','MedicationDoseLog',
                           'MedicationReaction','Measurement','ReproductiveObservation','MedicationSchedule',
                           'LaboratoryResult','MedicalDocument','CyclePrediction'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE "inputChannel" IN (''FORM'',''QUICK_LOG'',''VOICE'',''TEXT'',''IMAGE'',''CONNECTED_DATA'')', t) INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'Rollback refused: % has % records whose input channel would be lost', t, n;
    END IF;
  END LOOP;
END $$;

DROP TRIGGER "MedicalCondition_provenance_guard" ON "MedicalCondition";
ALTER TABLE "MedicalCondition" DROP CONSTRAINT "MedicalCondition_provenance_valid";
DROP TRIGGER "HealthEvent_provenance_guard" ON "HealthEvent";
ALTER TABLE "HealthEvent" DROP CONSTRAINT "HealthEvent_provenance_valid";
DROP TRIGGER "SymptomEntry_provenance_guard" ON "SymptomEntry";
ALTER TABLE "SymptomEntry" DROP CONSTRAINT "SymptomEntry_provenance_valid";
DROP TRIGGER "CycleRecord_provenance_guard" ON "CycleRecord";
ALTER TABLE "CycleRecord" DROP CONSTRAINT "CycleRecord_provenance_valid";
DROP TRIGGER "Medication_provenance_guard" ON "Medication";
ALTER TABLE "Medication" DROP CONSTRAINT "Medication_provenance_valid";
DROP TRIGGER "MedicationDoseLog_provenance_guard" ON "MedicationDoseLog";
ALTER TABLE "MedicationDoseLog" DROP CONSTRAINT "MedicationDoseLog_provenance_valid";
DROP TRIGGER "MedicationReaction_provenance_guard" ON "MedicationReaction";
ALTER TABLE "MedicationReaction" DROP CONSTRAINT "MedicationReaction_provenance_valid";
DROP TRIGGER "Measurement_provenance_guard" ON "Measurement";
ALTER TABLE "Measurement" DROP CONSTRAINT "Measurement_provenance_valid";
DROP TRIGGER "ReproductiveObservation_provenance_guard" ON "ReproductiveObservation";
ALTER TABLE "ReproductiveObservation" DROP CONSTRAINT "ReproductiveObservation_provenance_valid";
DROP TRIGGER "MedicationSchedule_provenance_guard" ON "MedicationSchedule";
ALTER TABLE "MedicationSchedule" DROP CONSTRAINT "MedicationSchedule_provenance_valid";
DROP TRIGGER "LaboratoryResult_provenance_guard" ON "LaboratoryResult";
ALTER TABLE "LaboratoryResult" DROP CONSTRAINT "LaboratoryResult_provenance_valid";
DROP TRIGGER "MedicalDocument_provenance_guard" ON "MedicalDocument";
ALTER TABLE "MedicalDocument" DROP CONSTRAINT "MedicalDocument_provenance_valid";
DROP TRIGGER "CyclePrediction_provenance_guard" ON "CyclePrediction";
ALTER TABLE "CyclePrediction" DROP CONSTRAINT "CyclePrediction_provenance_valid";
DROP TRIGGER "LaboratoryResult_evidence_guard" ON "LaboratoryResult";
DROP FUNCTION "femme_lab_result_evidence_guard"();
DROP FUNCTION "femme_provenance_guard"();
DROP FUNCTION "femme_provenance_valid"(text, "RecordSource", "VerificationStatus", "InputChannel");
DROP FUNCTION "femme_record_provenance_valid"("RecordSource", "VerificationStatus", "InputChannel");
ALTER TABLE "MedicalCondition" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "HealthEvent" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "SymptomEntry" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "CycleRecord" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "Medication" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "MedicationDoseLog" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "MedicationReaction" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "Measurement" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "ReproductiveObservation" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "LaboratoryResult" DROP COLUMN "inputChannel", ALTER COLUMN "source" SET DEFAULT 'USER_ENTERED', ALTER COLUMN "verification" SET DEFAULT 'UNVERIFIED';
ALTER TABLE "MedicationSchedule" DROP COLUMN "inputChannel", DROP COLUMN "source", DROP COLUMN "verification";
ALTER TABLE "CyclePrediction" DROP COLUMN "inputChannel", DROP COLUMN "source", DROP COLUMN "verification";
ALTER TABLE "MedicalDocument" DROP COLUMN "inputChannel", DROP COLUMN "source", DROP COLUMN "verification";
DROP TYPE "InputChannel";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205150000_provenance_taxonomy';

COMMIT;
