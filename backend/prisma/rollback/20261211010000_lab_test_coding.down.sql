-- Reverses 20261211010000_lab_test_coding. Refused while she has chosen or declined a test for any result: her choice would
-- be lost. Mappings the vocabulary made are removed with their columns; the printed names were never changed.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LaboratoryResult" WHERE "testMapping" IN ('CHOSEN', 'DECLINED')) THEN
    RAISE EXCEPTION 'Rollback refused: she has chosen laboratory tests';
  END IF;
END;
$$;

ALTER TABLE "LaboratoryResult" DISABLE TRIGGER "LaboratoryResult_revision_capture";
ALTER TABLE "LaboratoryResult" DROP CONSTRAINT "LaboratoryResult_test_coding";
UPDATE "LaboratoryResult" SET "testCode" = NULL WHERE "testVocabulary" = 'laboratory-test';
ALTER TABLE "LaboratoryResult" ENABLE TRIGGER "LaboratoryResult_revision_capture";
DROP INDEX "LaboratoryResult_userId_testCode_idx";
ALTER TABLE "LaboratoryResult" DROP COLUMN "testDisplay", DROP COLUMN "testLoinc", DROP COLUMN "testMapping", DROP COLUMN "testMappingReason", DROP COLUMN "testVersion", DROP COLUMN "testVocabulary";
DROP TYPE "LabTestMapping";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211010000_lab_test_coding';

COMMIT;
