-- M10.8 stage A (plan §4, D4): her daily PMDD entry, one per day. Additive: one new table and type. Owner only, on no
-- share, timeline or analysis.

BEGIN;

CREATE TYPE "DailyLevel" AS ENUM ('NONE', 'A_LITTLE', 'QUITE_A_LOT', 'SEVERE');

CREATE TABLE "PmddDay" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "irritability" "DailyLevel",
  "anxiety" "DailyLevel",
  "lowMood" "DailyLevel",
  "dayAffected" "DailyLevel",
  "lifeAffected" "DailyLevel",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PmddDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PmddDay_userId_day_key" ON "PmddDay"("userId", "day");
ALTER TABLE "PmddDay"
  ADD CONSTRAINT "PmddDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PmddDay_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "PmddDay_day_range" CHECK ("day" >= DATE '1900-01-01');
CREATE TRIGGER "PmddDay_provenance_guard" BEFORE INSERT OR UPDATE ON "PmddDay" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PmddDay_revision_capture" BEFORE UPDATE ON "PmddDay" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PmddDay_revision_cleanup" AFTER DELETE ON "PmddDay" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
