-- M12.2 stage D (frozen plan §4, D7): a photograph she keeps in one of her pregnancies. Additive: one new table. The file itself is in
-- private encrypted storage; this row holds where, its type, size and SHA-256. Owner only; on no timeline and no share.

BEGIN;

CREATE TABLE "PregnancyPhoto" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "caption" VARCHAR(200),
  "storageKey" TEXT NOT NULL,
  "mimeType" VARCHAR(32) NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "checksum" CHAR(64) NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PregnancyPhoto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PregnancyPhoto_day_from_1900" CHECK ("day" >= DATE '1900-01-01'),
  CONSTRAINT "PregnancyPhoto_image_only" CHECK ("mimeType" IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT "PregnancyPhoto_size_positive" CHECK ("fileSize" > 0),
  CONSTRAINT "PregnancyPhoto_checksum_hex" CHECK ("checksum" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "PregnancyPhoto_storageKey_key" ON "PregnancyPhoto"("storageKey");
ALTER TABLE "PregnancyPhoto"
  ADD CONSTRAINT "PregnancyPhoto_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyPhoto_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyPhoto_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "PregnancyPhoto_pregnancyId_day_idx" ON "PregnancyPhoto"("pregnancyId", "day");

-- Whose photo it is, in which pregnancy, and the file itself never change: only the day and the caption may be corrected, through a revision.
CREATE FUNCTION "femme_pregnancy_photo_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" <> OLD."pregnancyId" OR NEW."storageKey" <> OLD."storageKey"
     OR NEW."mimeType" <> OLD."mimeType" OR NEW."fileSize" <> OLD."fileSize" OR NEW."checksum" <> OLD."checksum" THEN
    RAISE EXCEPTION 'A pregnancy photo keeps its owner, its pregnancy and its file' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PregnancyPhoto_fixed" BEFORE UPDATE ON "PregnancyPhoto" FOR EACH ROW EXECUTE FUNCTION "femme_pregnancy_photo_fixed"();
CREATE TRIGGER "PregnancyPhoto_provenance_guard" BEFORE INSERT OR UPDATE ON "PregnancyPhoto" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PregnancyPhoto_revision_capture" BEFORE UPDATE ON "PregnancyPhoto" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PregnancyPhoto_revision_cleanup" AFTER DELETE ON "PregnancyPhoto" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
