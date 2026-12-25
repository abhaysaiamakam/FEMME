-- M7.5 stage C (plan §4, D3, D4, D6): her private conception records, the optional attempts log and the documents she links
-- to the journey. Additive: new tables and types only. Owner only; on no share, timeline or analysis.

BEGIN;

CREATE TYPE "TryingEnding" AS ENUM ('PAUSED', 'PREGNANT', 'STOPPED', 'OTHER');
CREATE TYPE "PregnancyTestResult" AS ENUM ('POSITIVE', 'NEGATIVE', 'INVALID', 'UNCLEAR');

CREATE TABLE "TryingPeriod" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "startedOn" DATE NOT NULL,
  "endedOn" DATE,
  "ending" "TryingEnding",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TryingPeriod_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "TryingPeriod"
  ADD CONSTRAINT "TryingPeriod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "TryingPeriod_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "TryingPeriod_provenance_guard" BEFORE INSERT OR UPDATE ON "TryingPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "TryingPeriod_revision_capture" BEFORE UPDATE ON "TryingPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "TryingPeriod_revision_cleanup" AFTER DELETE ON "TryingPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

CREATE UNIQUE INDEX "TryingPeriod_userId_startedOn_key" ON "TryingPeriod"("userId", "startedOn");
CREATE UNIQUE INDEX "TryingPeriod_one_open" ON "TryingPeriod"("userId") WHERE "endedOn" IS NULL;
ALTER TABLE "TryingPeriod" ADD CONSTRAINT "TryingPeriod_order" CHECK ("endedOn" IS NULL OR "endedOn" >= "startedOn"),
  ADD CONSTRAINT "TryingPeriod_ending" CHECK ("ending" IS NULL OR "endedOn" IS NOT NULL);

CREATE TABLE "PregnancyTest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "result" "PregnancyTestResult" NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PregnancyTest_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "PregnancyTest"
  ADD CONSTRAINT "PregnancyTest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PregnancyTest_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "PregnancyTest_provenance_guard" BEFORE INSERT OR UPDATE ON "PregnancyTest" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PregnancyTest_revision_capture" BEFORE UPDATE ON "PregnancyTest" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PregnancyTest_revision_cleanup" AFTER DELETE ON "PregnancyTest" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

CREATE UNIQUE INDEX "PregnancyTest_userId_day_key" ON "PregnancyTest"("userId", "day");

CREATE TABLE "AttemptDay" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttemptDay_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "AttemptDay"
  ADD CONSTRAINT "AttemptDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "AttemptDay_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "AttemptDay_provenance_guard" BEFORE INSERT OR UPDATE ON "AttemptDay" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

CREATE UNIQUE INDEX "AttemptDay_userId_day_key" ON "AttemptDay"("userId", "day");

-- She turned the attempts log on; no row means off (D6).
CREATE TABLE "FertilityLogSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "enabledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FertilityLogSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FertilityLogSetting_userId_key" ON "FertilityLogSetting"("userId");
ALTER TABLE "FertilityLogSetting" ADD CONSTRAINT "FertilityLogSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FertilityDocument" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "aboutPartner" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FertilityDocument_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FertilityDocument_documentId_key" ON "FertilityDocument"("documentId");
CREATE INDEX "FertilityDocument_userId_idx" ON "FertilityDocument"("userId");
ALTER TABLE "FertilityDocument"
  ADD CONSTRAINT "FertilityDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FertilityDocument_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
