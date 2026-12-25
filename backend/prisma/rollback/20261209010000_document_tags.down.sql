-- Reverses 20261209010000_document_tags. Refused while she has any tag: they would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DocumentTag") THEN
    RAISE EXCEPTION 'Rollback refused: document tags exist';
  END IF;
END;
$$;

DROP TABLE "DocumentTagLink", "DocumentTag";
DROP FUNCTION "femme_unused_tag_cleanup"();
DROP TYPE "DocumentTagKind";
DROP INDEX "MedicalDocument_id_userId_key";
DROP INDEX "MedicalCondition_id_userId_key";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209010000_document_tags';

COMMIT;
