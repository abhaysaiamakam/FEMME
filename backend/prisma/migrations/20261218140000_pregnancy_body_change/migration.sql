-- M12.2 stage C (frozen plan §4, D6): how her body is changing, noted by her in one of her pregnancies. Additive: one new table and
-- one type. Owner only; no photo yet; not on the timeline.

BEGIN;

CREATE TYPE "PregnancyBodyChangeCategory" AS ENUM ('SKIN', 'HAIR', 'BREASTS', 'BELLY', 'SWELLING', 'BACK_AND_HIPS', 'ENERGY', 'OTHER');

CREATE TABLE "PregnancyBodyChange" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "category" "PregnancyBodyChangeCategory" NOT NULL,
  "note" VARCHAR(500) NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PregnancyBodyChange_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PregnancyBodyChange_day_from_1900" CHECK ("day" >= DATE '1900-01-01'),
  CONSTRAINT "PregnancyBodyChange_note_not_blank" CHECK (length(btrim("note")) > 0)
);
ALTER TABLE "PregnancyBodyChange"
  ADD CONSTRAINT "PregnancyBodyChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyBodyChange_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyBodyChange_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "PregnancyBodyChange_pregnancyId_day_idx" ON "PregnancyBodyChange"("pregnancyId", "day");

-- Whose entry it is, and in which pregnancy, never changes: only the day, the category and the note may be corrected, through a revision.
CREATE FUNCTION "femme_pregnancy_body_change_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" <> OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A body-change entry keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PregnancyBodyChange_fixed" BEFORE UPDATE ON "PregnancyBodyChange" FOR EACH ROW EXECUTE FUNCTION "femme_pregnancy_body_change_fixed"();
CREATE TRIGGER "PregnancyBodyChange_provenance_guard" BEFORE INSERT OR UPDATE ON "PregnancyBodyChange" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PregnancyBodyChange_revision_capture" BEFORE UPDATE ON "PregnancyBodyChange" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PregnancyBodyChange_revision_cleanup" AFTER DELETE ON "PregnancyBodyChange" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
