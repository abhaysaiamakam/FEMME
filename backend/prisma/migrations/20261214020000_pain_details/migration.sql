-- M10.6/M10.7 stage A (plan §4, D2, D3): what a pelvic pain or cramps record of hers was like, and which of her recorded
-- doses she took for it. Additive: two new tables and two types. Owner only; not finding inputs.

BEGIN;

CREATE TYPE "DailyImpact" AS ENUM ('NONE', 'SOME', 'A_LOT', 'STOPPED_ME');
CREATE TYPE "PainMedicineResponse" AS ENUM ('HELPED', 'HELPED_A_LITTLE', 'DID_NOT_HELP', 'NOT_SURE');

CREATE TABLE "PainDetail" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "symptomEntryId" TEXT NOT NULL,
  "feels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "dailyImpact" "DailyImpact",
  "duringSex" BOOLEAN,
  "openingBowels" BOOLEAN,
  "passingUrine" BOOLEAN,
  "listsVersion" INTEGER NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PainDetail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PainDetail_symptomEntryId_key" ON "PainDetail"("symptomEntryId");
CREATE UNIQUE INDEX "PainDetail_symptomEntryId_userId_key" ON "PainDetail"("symptomEntryId", "userId");
CREATE UNIQUE INDEX "PainDetail_id_userId_key" ON "PainDetail"("id", "userId");
CREATE INDEX "PainDetail_userId_idx" ON "PainDetail"("userId");
ALTER TABLE "PainDetail"
  ADD CONSTRAINT "PainDetail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PainDetail_symptomEntryId_userId_fkey" FOREIGN KEY ("symptomEntryId", "userId") REFERENCES "SymptomEntry"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PainDetail_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "PainDetail_feels" CHECK (cardinality("feels") <= 5);

CREATE TABLE "PainDetailMedicine" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "painDetailId" TEXT NOT NULL,
  "doseLogId" TEXT NOT NULL,
  "response" "PainMedicineResponse",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PainDetailMedicine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PainDetailMedicine_doseLogId_key" ON "PainDetailMedicine"("doseLogId");
CREATE UNIQUE INDEX "PainDetailMedicine_doseLogId_userId_key" ON "PainDetailMedicine"("doseLogId", "userId");
CREATE INDEX "PainDetailMedicine_painDetailId_idx" ON "PainDetailMedicine"("painDetailId");
CREATE INDEX "PainDetailMedicine_userId_idx" ON "PainDetailMedicine"("userId");
ALTER TABLE "PainDetailMedicine"
  ADD CONSTRAINT "PainDetailMedicine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PainDetailMedicine_painDetailId_userId_fkey" FOREIGN KEY ("painDetailId", "userId") REFERENCES "PainDetail"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PainDetailMedicine_doseLogId_userId_fkey" FOREIGN KEY ("doseLogId", "userId") REFERENCES "MedicationDoseLog"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PainDetailMedicine_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));

CREATE TRIGGER "PainDetail_provenance_guard" BEFORE INSERT OR UPDATE ON "PainDetail" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PainDetail_revision_capture" BEFORE UPDATE ON "PainDetail" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PainDetail_revision_cleanup" AFTER DELETE ON "PainDetail" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "PainDetailMedicine_provenance_guard" BEFORE INSERT OR UPDATE ON "PainDetailMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PainDetailMedicine_revision_capture" BEFORE UPDATE ON "PainDetailMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PainDetailMedicine_revision_cleanup" AFTER DELETE ON "PainDetailMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
