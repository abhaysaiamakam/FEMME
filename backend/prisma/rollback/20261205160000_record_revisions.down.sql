-- Rollback for 20261205160000_record_revisions (M2.2).
-- Refuses (changing nothing) once any revision exists, because dropping it would destroy
-- correction history. Legacy blood-pressure pairings are cleared (re-derived on re-apply);
-- pairs written since M2.2 remain as ordinary systolic/diastolic rows. Run with the previous
-- application version, in one transaction.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "RecordRevision") THEN
    RAISE EXCEPTION 'Rollback refused: record revisions exist and would be lost';
  END IF;
END $$;

DROP TRIGGER "MedicalCondition_revision_capture" ON "MedicalCondition";
DROP TRIGGER "MedicalCondition_revision_cleanup" ON "MedicalCondition";
DROP TRIGGER "HealthEvent_revision_capture" ON "HealthEvent";
DROP TRIGGER "HealthEvent_revision_cleanup" ON "HealthEvent";
DROP TRIGGER "SymptomEntry_revision_capture" ON "SymptomEntry";
DROP TRIGGER "SymptomEntry_revision_cleanup" ON "SymptomEntry";
DROP TRIGGER "CycleRecord_revision_capture" ON "CycleRecord";
DROP TRIGGER "CycleRecord_revision_cleanup" ON "CycleRecord";
DROP TRIGGER "ReproductiveObservation_revision_capture" ON "ReproductiveObservation";
DROP TRIGGER "ReproductiveObservation_revision_cleanup" ON "ReproductiveObservation";
DROP TRIGGER "Medication_revision_capture" ON "Medication";
DROP TRIGGER "Medication_revision_cleanup" ON "Medication";
DROP TRIGGER "MedicationSchedule_revision_capture" ON "MedicationSchedule";
DROP TRIGGER "MedicationSchedule_revision_cleanup" ON "MedicationSchedule";
DROP TRIGGER "MedicationDoseLog_revision_capture" ON "MedicationDoseLog";
DROP TRIGGER "MedicationDoseLog_revision_cleanup" ON "MedicationDoseLog";
DROP TRIGGER "MedicationReaction_revision_capture" ON "MedicationReaction";
DROP TRIGGER "MedicationReaction_revision_cleanup" ON "MedicationReaction";
DROP TRIGGER "Measurement_revision_capture" ON "Measurement";
DROP TRIGGER "Measurement_revision_cleanup" ON "Measurement";
DROP TRIGGER "LaboratoryResult_revision_capture" ON "LaboratoryResult";
DROP TRIGGER "LaboratoryResult_revision_cleanup" ON "LaboratoryResult";
DROP TRIGGER "RecordRevision_guard" ON "RecordRevision";
DROP FUNCTION "femme_record_revision_guard"();
DROP FUNCTION "femme_record_revision_cleanup"();
DROP FUNCTION "femme_record_revision_capture"();
DROP FUNCTION "femme_revision_workflow_allowed"(text, text);
DROP TRIGGER "Measurement_blood_pressure_pair_check" ON "Measurement";
DROP FUNCTION "femme_blood_pressure_pair_check"();
DROP TRIGGER "Measurement_blood_pressure_insert_guard" ON "Measurement";
DROP FUNCTION "femme_blood_pressure_insert_guard"();
ALTER TABLE "Measurement" DROP CONSTRAINT "Measurement_pairing_blood_pressure_only", DROP CONSTRAINT "Measurement_review_flag_unpaired_only";
DROP INDEX "Measurement_pairingId_type_key";
ALTER TABLE "Measurement" DROP COLUMN "pairingId", DROP COLUMN "pairingReviewRequired", DROP COLUMN "updatedAt";
ALTER TABLE "MedicalCondition" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "HealthEvent" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "SymptomEntry" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "CycleRecord" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "ReproductiveObservation" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "Medication" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "MedicationSchedule" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "MedicationDoseLog" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "MedicationReaction" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "Measurement" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
ALTER TABLE "LaboratoryResult" DROP COLUMN "revision", DROP COLUMN "lastCorrectedAt", DROP COLUMN "revisionBaselineLegacy";
DROP TABLE "RecordRevision";
DROP TYPE "RevisionSnapshotKind";
DROP TYPE "RevisionReason";
DROP TYPE "RevisionActorKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205160000_record_revisions';

COMMIT;
