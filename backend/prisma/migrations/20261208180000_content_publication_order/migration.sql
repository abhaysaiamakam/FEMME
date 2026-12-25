-- M3.2 gate G2 (owner-approved 2026-12-08): a version older than one already published is never published. Draft a new
-- version instead. Rollback: prisma/rollback.
BEGIN;

CREATE FUNCTION "femme_content_publication_order"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" = 'PUBLISHED' AND OLD."status" IS DISTINCT FROM NEW."status" AND EXISTS (
    SELECT 1 FROM "ContentVersion"
    WHERE "contentItemId" = NEW."contentItemId" AND "number" > NEW."number" AND "publishedAt" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A version older than one already published cannot be published (G2)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentVersion_zz_publication_order" BEFORE UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_publication_order"();

COMMIT;
