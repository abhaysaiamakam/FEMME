-- M3.2 stage B: who published and who retired content (plan D4, D6, D8; GOV-010, GOV-011). Additive. Rollback: prisma/rollback.
BEGIN;

ALTER TABLE "ContentVersion"
  ADD COLUMN "publishedById" TEXT,
  ADD COLUMN "retiredById" TEXT,
  ADD COLUMN "retiredReason" VARCHAR(500);
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_retiredById_fkey" FOREIGN KEY ("retiredById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_publisher_not_author" CHECK ("publishedById" IS NULL OR "publishedById" <> "authorId");

-- Publication needs a named publisher who is an active clinical reviewer, and no cited source retired (D4, D6). Checked
-- at commit, so the older rules still refuse what they refused, for their own reasons.
CREATE FUNCTION "femme_content_version_publication"() RETURNS trigger AS $$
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
CREATE CONSTRAINT TRIGGER "ContentVersion_publication" AFTER UPDATE ON "ContentVersion"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "femme_content_version_publication"();

-- Who published does not change afterwards.
CREATE FUNCTION "femme_content_version_publisher"() RETURNS trigger AS $$
BEGIN
  IF OLD."publishedById" IS NOT NULL AND NEW."publishedById" IS DISTINCT FROM OLD."publishedById" THEN
    RAISE EXCEPTION 'The publisher of a version cannot be rewritten (GOV-011)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ContentVersion_zz_publisher_guard" BEFORE UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_publisher"();

COMMIT;
