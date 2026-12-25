-- M12.2 stage B (frozen plan §4, D5): a milestone she noted in one of her pregnancies. Additive: one new table. Owner only.

BEGIN;

CREATE TABLE "PregnancyMilestone" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "day" DATE NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PregnancyMilestone_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PregnancyMilestone_day_from_1900" CHECK ("day" >= DATE '1900-01-01'),
  CONSTRAINT "PregnancyMilestone_title_not_blank" CHECK (length(btrim("title")) > 0)
);
ALTER TABLE "PregnancyMilestone"
  ADD CONSTRAINT "PregnancyMilestone_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyMilestone_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyMilestone_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "PregnancyMilestone_pregnancyId_day_idx" ON "PregnancyMilestone"("pregnancyId", "day");

-- Whose milestone it is, and in which pregnancy, never changes: only the title and the day may be corrected, through a revision.
CREATE FUNCTION "femme_pregnancy_milestone_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" <> OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A pregnancy milestone keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PregnancyMilestone_fixed" BEFORE UPDATE ON "PregnancyMilestone" FOR EACH ROW EXECUTE FUNCTION "femme_pregnancy_milestone_fixed"();
CREATE TRIGGER "PregnancyMilestone_provenance_guard" BEFORE INSERT OR UPDATE ON "PregnancyMilestone" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PregnancyMilestone_revision_capture" BEFORE UPDATE ON "PregnancyMilestone" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PregnancyMilestone_revision_cleanup" AFTER DELETE ON "PregnancyMilestone" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
