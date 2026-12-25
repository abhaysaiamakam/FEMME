-- Reverses 20261209030000_document_tag_lock_order. No data changes; concurrent deletions can deadlock again.

BEGIN;

DROP TRIGGER "MedicalCondition_tag_lock_order" ON "MedicalCondition";
DROP TRIGGER "MedicalDocument_tag_lock_order" ON "MedicalDocument";
DROP FUNCTION "femme_tag_lock_before_delete"();

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209030000_document_tag_lock_order';

COMMIT;
