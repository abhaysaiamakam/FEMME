-- Rollback of 20261208200000_content_publication_rules: restores the stage B publication function; no data is touched.
BEGIN;

CREATE OR REPLACE FUNCTION "femme_content_version_publication"() RETURNS trigger AS $$
BEGIN
  IF NOT (NEW."status" = 'PUBLISHED' AND OLD."status" IS DISTINCT FROM NEW."status") THEN
    RETURN NULL;
  END IF;
  IF NEW."publishedById" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "StaffAccount" account JOIN "StaffRoleAssignment" role ON role."staffId" = account."id"
    WHERE account."id" = NEW."publishedById" AND account."status" = 'ACTIVE'
      AND role."role" = 'CLINICAL_REVIEWER' AND role."revokedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'Publication needs an active clinical reviewer as publisher (D4)';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "ContentVersionEvidence" cite JOIN "EvidenceSource" source ON source."id" = cite."evidenceSourceId"
    WHERE cite."contentVersionId" = NEW."id" AND source."status" = 'RETIRED'
  ) THEN
    RAISE EXCEPTION 'A version citing a retired source cannot be published (D6)';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208200000_content_publication_rules';
COMMIT;
