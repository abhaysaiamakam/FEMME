-- M10.3 stage A (plan §4, D3): what came with a headache she marked as a migraine episode, and which of her recorded
-- doses she took for it. Additive: two new tables, one new type, and two unique indexes that let ownership be a foreign
-- key. No existing row is changed.

BEGIN;

CREATE TYPE "MigraineMedicineResponse" AS ENUM ('HELPED', 'HELPED_A_LITTLE', 'DID_NOT_HELP', 'NOT_SURE');

CREATE UNIQUE INDEX "SymptomEntry_id_userId_key" ON "SymptomEntry"("id", "userId");
CREATE UNIQUE INDEX "MedicationDoseLog_id_userId_key" ON "MedicationDoseLog"("id", "userId");

CREATE TABLE "MigraineEpisode" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "symptomEntryId" TEXT NOT NULL,
  "nausea" BOOLEAN,
  "lightSensitivity" BOOLEAN,
  "soundSensitivity" BOOLEAN,
  "headAreas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "triggers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "triggerNote" TEXT,
  "weather" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "weatherNote" TEXT,
  "listsVersion" INTEGER NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MigraineEpisode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MigraineEpisode_symptomEntryId_key" ON "MigraineEpisode"("symptomEntryId");
CREATE UNIQUE INDEX "MigraineEpisode_symptomEntryId_userId_key" ON "MigraineEpisode"("symptomEntryId", "userId");
CREATE UNIQUE INDEX "MigraineEpisode_id_userId_key" ON "MigraineEpisode"("id", "userId");
CREATE INDEX "MigraineEpisode_userId_idx" ON "MigraineEpisode"("userId");
ALTER TABLE "MigraineEpisode"
  ADD CONSTRAINT "MigraineEpisode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MigraineEpisode_symptomEntryId_userId_fkey" FOREIGN KEY ("symptomEntryId", "userId") REFERENCES "SymptomEntry"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MigraineEpisode_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "MigraineEpisode_lists" CHECK (cardinality("headAreas") <= 12 AND cardinality("triggers") <= 12 AND cardinality("weather") <= 12),
  ADD CONSTRAINT "MigraineEpisode_notes" CHECK (COALESCE(char_length("triggerNote"), 1) BETWEEN 1 AND 500 AND COALESCE(char_length("weatherNote"), 1) BETWEEN 1 AND 500);

CREATE TABLE "MigraineEpisodeMedicine" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "episodeId" TEXT NOT NULL,
  "doseLogId" TEXT NOT NULL,
  "response" "MigraineMedicineResponse",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MigraineEpisodeMedicine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MigraineEpisodeMedicine_doseLogId_key" ON "MigraineEpisodeMedicine"("doseLogId");
CREATE UNIQUE INDEX "MigraineEpisodeMedicine_doseLogId_userId_key" ON "MigraineEpisodeMedicine"("doseLogId", "userId");
CREATE INDEX "MigraineEpisodeMedicine_episodeId_idx" ON "MigraineEpisodeMedicine"("episodeId");
CREATE INDEX "MigraineEpisodeMedicine_userId_idx" ON "MigraineEpisodeMedicine"("userId");
ALTER TABLE "MigraineEpisodeMedicine"
  ADD CONSTRAINT "MigraineEpisodeMedicine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MigraineEpisodeMedicine_episodeId_userId_fkey" FOREIGN KEY ("episodeId", "userId") REFERENCES "MigraineEpisode"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MigraineEpisodeMedicine_doseLogId_userId_fkey" FOREIGN KEY ("doseLogId", "userId") REFERENCES "MedicationDoseLog"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MigraineEpisodeMedicine_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));

CREATE TRIGGER "MigraineEpisode_provenance_guard" BEFORE INSERT OR UPDATE ON "MigraineEpisode" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MigraineEpisode_revision_capture" BEFORE UPDATE ON "MigraineEpisode" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MigraineEpisode_revision_cleanup" AFTER DELETE ON "MigraineEpisode" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "MigraineEpisode_finding_stale" AFTER INSERT OR DELETE ON "MigraineEpisode" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();
CREATE TRIGGER "MigraineEpisodeMedicine_provenance_guard" BEFORE INSERT OR UPDATE ON "MigraineEpisodeMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "MigraineEpisodeMedicine_revision_capture" BEFORE UPDATE ON "MigraineEpisodeMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "MigraineEpisodeMedicine_revision_cleanup" AFTER DELETE ON "MigraineEpisodeMedicine" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry',
               'WellbeingCheckIn','MigraineEpisode']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
