-- M12.1 stage A (frozen plan §4): the stage she confirmed. Additive: one new table and two types. Owner only.
-- A woman with no row is UNSET (not a stored stage). Nothing here writes a row; only her confirmed request does.

BEGIN;

CREATE TYPE "LifeStage" AS ENUM ('TRACKING', 'CONCEIVING', 'PREGNANT', 'PREGNANCY_ENDED', 'POSTPARTUM', 'MOTHERHOOD', 'PERIMENOPAUSE', 'MENOPAUSE');
CREATE TYPE "LifeStageSupportKind" AS ENUM ('TRYING_PERIOD', 'PREGNANCY', 'PERIODS_STOPPED_STATEMENT');

CREATE TABLE "LifeStageEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "stage" "LifeStage" NOT NULL,
  "position" INTEGER NOT NULL,
  "effectiveOn" DATE,
  "supportKind" "LifeStageSupportKind",
  "supportId" TEXT,
  "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LifeStageEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LifeStageEntry_position_positive" CHECK ("position" >= 1),
  CONSTRAINT "LifeStageEntry_day_from_1900" CHECK ("effectiveOn" IS NULL OR "effectiveOn" >= DATE '1900-01-01'),
  CONSTRAINT "LifeStageEntry_support_together" CHECK (("supportKind" IS NULL) = ("supportId" IS NULL))
);
ALTER TABLE "LifeStageEntry"
  ADD CONSTRAINT "LifeStageEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LifeStageEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE UNIQUE INDEX "LifeStageEntry_userId_position_key" ON "LifeStageEntry"("userId", "position");

-- What she confirmed never changes: only the day and the supporting record may be corrected, through a revision.
CREATE FUNCTION "femme_life_stage_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."stage" <> OLD."stage" OR NEW."position" <> OLD."position" OR NEW."confirmedAt" <> OLD."confirmedAt" THEN
    RAISE EXCEPTION 'A life-stage entry keeps its stage, position and confirmation time' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LifeStageEntry_fixed" BEFORE UPDATE ON "LifeStageEntry" FOR EACH ROW EXECUTE FUNCTION "femme_life_stage_fixed"();
CREATE TRIGGER "LifeStageEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "LifeStageEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "LifeStageEntry_revision_capture" BEFORE UPDATE ON "LifeStageEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "LifeStageEntry_revision_cleanup" AFTER DELETE ON "LifeStageEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
