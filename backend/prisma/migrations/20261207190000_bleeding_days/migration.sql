-- M7.4 stage C (REP-005, DD-013): optional bleeding intensity per day. Additive: one new table with the shared record
-- rules (provenance ADR-041, revisions ADR-043); no existing row is changed. At most one entry per woman and day.
-- Deliberately not listed for findings, so the findings store refuses to name it: no analysis may read it until a later
-- decision (M7.4 plan, section 12).

BEGIN;

CREATE TABLE "BleedingDay" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "intensity" "BleedingIntensity" NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BleedingDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BleedingDay_userId_day_key" ON "BleedingDay"("userId", "day");
ALTER TABLE "BleedingDay" ADD CONSTRAINT "BleedingDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BleedingDay"
  ADD CONSTRAINT "BleedingDay_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "BleedingDay_day_range" CHECK ("day" >= DATE '1900-01-01');
CREATE TRIGGER "BleedingDay_provenance_guard" BEFORE INSERT OR UPDATE ON "BleedingDay" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "BleedingDay_revision_capture" BEFORE UPDATE ON "BleedingDay" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "BleedingDay_revision_cleanup" AFTER DELETE ON "BleedingDay" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
