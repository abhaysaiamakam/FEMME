-- Reverses 20261209000000_document_intake. Refused while a document is a medical certificate: older code cannot read it.
-- PostgreSQL cannot drop an enum value: 'MEDICAL_CERTIFICATE' stays in the type (unused).

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MedicalDocument" WHERE "type"::text = 'MEDICAL_CERTIFICATE') THEN
    RAISE EXCEPTION 'Rollback refused: medical certificates exist';
  END IF;
END;
$$;

DROP TRIGGER "MedicalDocument_linked_prescription_guard" ON "MedicalDocument";
DROP FUNCTION "femme_linked_prescription_guard"();
DROP TRIGGER "Medication_prescription_link_guard" ON "Medication";
DROP FUNCTION "femme_prescription_link_guard"();
DROP INDEX "MedicalDocument_userId_checksum_idx";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209000000_document_intake';

COMMIT;
