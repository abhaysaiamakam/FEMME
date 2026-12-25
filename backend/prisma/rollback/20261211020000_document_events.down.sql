-- Reverses 20261211020000_document_events. Document histories and correction counts are removed; documents, readings
-- and reviews are untouched. Refused while any event was written live (not reconstructed): that history would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DocumentEvent" WHERE NOT "reconstructed") THEN
    RAISE EXCEPTION 'Rollback refused: document history recorded since the migration exists';
  END IF;
END;
$$;

DROP TRIGGER "DocumentEvent_append_only" ON "DocumentEvent";
DROP FUNCTION "femme_document_event_append_only"();
DROP TABLE "DocumentEvent", "ExtractionCorrectionCount";
DROP TYPE "DocumentEventKind";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211020000_document_events';

COMMIT;
