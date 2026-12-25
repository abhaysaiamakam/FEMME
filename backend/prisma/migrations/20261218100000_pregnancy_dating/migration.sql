-- M12.2 stage A (frozen plan §4): a basis for dating one of her pregnancies, entered by her. Additive: one new table, one type
-- and a unique index on Pregnancy (id, userId) so that a dating entry can never point at another woman's pregnancy. Owner only.

BEGIN;

CREATE TYPE "PregnancyDatingBasis" AS ENUM ('LAST_PERIOD', 'ULTRASOUND', 'IVF_TRANSFER', 'CLINICIAN_DUE_DATE');

CREATE UNIQUE INDEX "Pregnancy_id_userId_key" ON "Pregnancy"("id", "userId");

CREATE TABLE "PregnancyDating" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "basis" "PregnancyDatingBasis" NOT NULL,
  "basisDate" DATE NOT NULL,
  "ageDays" INTEGER,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PregnancyDating_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PregnancyDating_date_from_1900" CHECK ("basisDate" >= DATE '1900-01-01'),
  CONSTRAINT "PregnancyDating_age_non_negative" CHECK ("ageDays" IS NULL OR "ageDays" >= 0),
  -- an age belongs to a scan or a transfer, and to nothing else
  CONSTRAINT "PregnancyDating_age_with_basis" CHECK (("basis" IN ('ULTRASOUND', 'IVF_TRANSFER')) = ("ageDays" IS NOT NULL))
);
ALTER TABLE "PregnancyDating"
  ADD CONSTRAINT "PregnancyDating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyDating_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyDating_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "PregnancyDating_pregnancyId_createdAt_idx" ON "PregnancyDating"("pregnancyId", "createdAt");

-- What she entered about whose pregnancy and which kind never changes: only the date and the age may be corrected, through a revision.
CREATE FUNCTION "femme_pregnancy_dating_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" <> OLD."pregnancyId" OR NEW."basis" <> OLD."basis" THEN
    RAISE EXCEPTION 'A dating entry keeps its owner, its pregnancy and its kind' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PregnancyDating_fixed" BEFORE UPDATE ON "PregnancyDating" FOR EACH ROW EXECUTE FUNCTION "femme_pregnancy_dating_fixed"();
CREATE TRIGGER "PregnancyDating_provenance_guard" BEFORE INSERT OR UPDATE ON "PregnancyDating" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PregnancyDating_revision_capture" BEFORE UPDATE ON "PregnancyDating" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PregnancyDating_revision_cleanup" AFTER DELETE ON "PregnancyDating" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
