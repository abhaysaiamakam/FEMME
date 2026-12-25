-- M10.1 stage D (WEL-042, CND-GEN-003, INP-111, INP-115): wellbeing check-ins, the private journal, and pain on the
-- symptom record. Additive: two new tables and three nullable columns on "SymptomEntry"; no existing row is changed.
-- Ratings are her own and are never scored or interpreted. The length limits are input bounds.

BEGIN;

CREATE TYPE "WellbeingKind" AS ENUM ('MOOD', 'ENERGY', 'FATIGUE', 'STRESS');

CREATE TABLE "WellbeingCheckIn" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" "WellbeingKind" NOT NULL,
  "rating" INTEGER,
  "stressLevel" "StressLevel",
  "note" TEXT,
  "occurredAt" TIMESTAMP(3),
  "occurredOn" DATE,
  "occurredPrecision" "DatePrecision",
  "occurredTimeZone" TEXT,
  "occurredTimeZoneSource" "TimeZoneSource",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WellbeingCheckIn_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "WellbeingCheckIn" ADD CONSTRAINT "WellbeingCheckIn_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WellbeingCheckIn"
  ADD CONSTRAINT "WellbeingCheckIn_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  -- always stated, as a day or an exact time
  ADD CONSTRAINT "WellbeingCheckIn_occurred_required" CHECK ("occurredPrecision" IS NOT NULL AND "occurredPrecision" IN ('DATETIME', 'DAY')),
  ADD CONSTRAINT "WellbeingCheckIn_occurred_date" CHECK ("femme_record_partial_valid"("occurredAt", "occurredOn", "occurredPrecision", "occurredTimeZone", "occurredTimeZoneSource"));
CREATE TRIGGER "WellbeingCheckIn_provenance_guard" BEFORE INSERT OR UPDATE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "WellbeingCheckIn_date_capture" BEFORE INSERT OR UPDATE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('occurred');
CREATE TRIGGER "WellbeingCheckIn_revision_capture" BEFORE UPDATE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "WellbeingCheckIn_revision_cleanup" AFTER DELETE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE INDEX "WellbeingCheckIn_userId_listOrder_idx" ON "WellbeingCheckIn" ("userId", (COALESCE("occurredAt", "occurredOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "WellbeingCheckIn"
  ADD CONSTRAINT "WellbeingCheckIn_rating_check" CHECK (
    ("kind" = 'STRESS' AND "stressLevel" IS NOT NULL AND "rating" IS NULL)
    OR ("kind" <> 'STRESS' AND "stressLevel" IS NULL AND "rating" IS NOT NULL AND "rating" BETWEEN 1 AND 5)),
  ADD CONSTRAINT "WellbeingCheckIn_note_length" CHECK ("note" IS NULL OR char_length("note") <= 2000);
CREATE TRIGGER "WellbeingCheckIn_finding_stale" AFTER INSERT OR DELETE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();

-- The journal is deliberately not listed for findings: the findings store therefore refuses to name it as an input.
CREATE TABLE "JournalEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3),
  "occurredOn" DATE,
  "occurredPrecision" "DatePrecision",
  "occurredTimeZone" TEXT,
  "occurredTimeZoneSource" "TimeZoneSource",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalEntry"
  ADD CONSTRAINT "JournalEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  -- always stated, as a day or an exact time
  ADD CONSTRAINT "JournalEntry_occurred_required" CHECK ("occurredPrecision" IS NOT NULL AND "occurredPrecision" IN ('DATETIME', 'DAY')),
  ADD CONSTRAINT "JournalEntry_occurred_date" CHECK ("femme_record_partial_valid"("occurredAt", "occurredOn", "occurredPrecision", "occurredTimeZone", "occurredTimeZoneSource"));
CREATE TRIGGER "JournalEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "JournalEntry_date_capture" BEFORE INSERT OR UPDATE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('occurred');
CREATE TRIGGER "JournalEntry_revision_capture" BEFORE UPDATE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "JournalEntry_revision_cleanup" AFTER DELETE ON "JournalEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE INDEX "JournalEntry_userId_listOrder_idx" ON "JournalEntry" ("userId", (COALESCE("occurredAt", "occurredOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "JournalEntry"
  ADD CONSTRAINT "JournalEntry_content_length" CHECK (char_length(btrim("content")) >= 1 AND char_length("content") <= 10000);

ALTER TABLE "SymptomEntry" ADD COLUMN "painScore" INTEGER, ADD COLUMN "painLocations" TEXT[], ADD COLUMN "painLocationsVersion" INTEGER;
ALTER TABLE "SymptomEntry"
  ADD CONSTRAINT "SymptomEntry_pain_score_range" CHECK ("painScore" IS NULL OR "painScore" BETWEEN 0 AND 10),
  ADD CONSTRAINT "SymptomEntry_pain_locations_check" CHECK (
    COALESCE(cardinality("painLocations"), 0) <= 10 AND ((COALESCE(cardinality("painLocations"), 0) > 0) = ("painLocationsVersion" IS NOT NULL)));

CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry',
               'WellbeingCheckIn']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
