-- M10.4 stage A (plan §4, D3): where on her body an acne, hair-growth or hair-loss record of hers is. Additive: one new
-- table. Severity and dates stay on the symptom record. Not a finding input.

BEGIN;

CREATE TABLE "SkinHairDetail" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "symptomEntryId" TEXT NOT NULL,
  "areas" TEXT[] NOT NULL,
  "listsVersion" INTEGER NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SkinHairDetail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SkinHairDetail_symptomEntryId_key" ON "SkinHairDetail"("symptomEntryId");
CREATE UNIQUE INDEX "SkinHairDetail_symptomEntryId_userId_key" ON "SkinHairDetail"("symptomEntryId", "userId");
CREATE INDEX "SkinHairDetail_userId_idx" ON "SkinHairDetail"("userId");
ALTER TABLE "SkinHairDetail"
  ADD CONSTRAINT "SkinHairDetail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SkinHairDetail_symptomEntryId_userId_fkey" FOREIGN KEY ("symptomEntryId", "userId") REFERENCES "SymptomEntry"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SkinHairDetail_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "SkinHairDetail_areas" CHECK (cardinality("areas") BETWEEN 1 AND 12);

CREATE TRIGGER "SkinHairDetail_provenance_guard" BEFORE INSERT OR UPDATE ON "SkinHairDetail" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "SkinHairDetail_revision_capture" BEFORE UPDATE ON "SkinHairDetail" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "SkinHairDetail_revision_cleanup" AFTER DELETE ON "SkinHairDetail" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
