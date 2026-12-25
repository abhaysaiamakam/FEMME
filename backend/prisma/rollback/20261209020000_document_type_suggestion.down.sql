-- Reverses 20261209020000_document_type_suggestion. Suggestions are lost; they are made again by processing, and no
-- document's type changes.

BEGIN;

ALTER TABLE "MedicalDocument" DROP CONSTRAINT "MedicalDocument_suggestion";
ALTER TABLE "MedicalDocument" DROP COLUMN "suggestedType", DROP COLUMN "suggestedLevel", DROP COLUMN "suggestedRules";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209020000_document_type_suggestion';

COMMIT;
