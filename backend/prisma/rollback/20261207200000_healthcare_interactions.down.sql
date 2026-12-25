-- Rollback of 20261207200000_healthcare_interactions. Refused while any clinician, facility or document link exists,
-- in a record or in its history: the previous shape cannot hold them.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "HealthEvent" WHERE "clinicianName" IS NOT NULL OR "facilityName" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "MedicalDocument" WHERE "healthEventId" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "RecordRevision" WHERE "recordTable" = 'HealthEvent' AND ("snapshot" ->> 'clinicianName' IS NOT NULL OR "snapshot" ->> 'facilityName' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Rollback refused: healthcare interaction details exist';
  END IF;
END $$;
DROP TRIGGER "MedicalDocument_interaction_guard" ON "MedicalDocument";
DROP TRIGGER "HealthEvent_documents_guard" ON "HealthEvent";
DROP FUNCTION "femme_document_interaction_guard"();
DROP FUNCTION "femme_event_documents_guard"();
ALTER TABLE "MedicalDocument" DROP CONSTRAINT "MedicalDocument_healthEventId_userId_fkey";
DROP INDEX "MedicalDocument_healthEventId_idx";
ALTER TABLE "MedicalDocument" DROP COLUMN "healthEventId";
DROP INDEX "HealthEvent_id_userId_key";
ALTER TABLE "HealthEvent" DROP CONSTRAINT "HealthEvent_interaction_fields", DROP CONSTRAINT "HealthEvent_interaction_length",
  DROP COLUMN "clinicianName", DROP COLUMN "facilityName";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207200000_healthcare_interactions';
COMMIT;
