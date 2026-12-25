-- M10.1 stage B (WEL-038, WEL-040, INP-113, INP-119): her sleep and activity logs. Additive: two new tables with the
-- shared record rules (provenance ADR-041, revisions ADR-043, partial dates ADR-046). No existing row is changed.
-- Values are stored and shown only: no score, target, threshold or interpretation. The length limits are input bounds.

BEGIN;

CREATE TYPE "ActivityEffort" AS ENUM ('LIGHT', 'MODERATE', 'VIGOROUS');

CREATE TABLE "SleepEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3),
  "startedOn" DATE,
  "startedPrecision" "DatePrecision",
  "startedTimeZone" TEXT,
  "startedTimeZoneSource" "TimeZoneSource",
  "endedAt" TIMESTAMP(3),
  "endedOn" DATE,
  "endedPrecision" "DatePrecision",
  "endedTimeZone" TEXT,
  "endedTimeZoneSource" "TimeZoneSource",
  "durationMinutes" INTEGER,
  "quality" "SleepQuality",
  "note" TEXT,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SleepEntry_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "SleepEntry" ADD CONSTRAINT "SleepEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SleepEntry"
  ADD CONSTRAINT "SleepEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "SleepEntry_started_required" CHECK ("startedPrecision" IS NOT NULL),
  ADD CONSTRAINT "SleepEntry_started_date" CHECK ("femme_record_partial_valid"("startedAt", "startedOn", "startedPrecision", "startedTimeZone", "startedTimeZoneSource")),
  ADD CONSTRAINT "SleepEntry_duration_range" CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 1 AND 10080),
  ADD CONSTRAINT "SleepEntry_note_length" CHECK ("note" IS NULL OR char_length("note") <= 2000);
CREATE TRIGGER "SleepEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "SleepEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "SleepEntry_revision_capture" BEFORE UPDATE ON "SleepEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "SleepEntry_revision_cleanup" AFTER DELETE ON "SleepEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "SleepEntry_finding_stale" AFTER INSERT OR DELETE ON "SleepEntry" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();
-- List order: newest first; a period by its start; an UNKNOWN time by when the entry was saved (ordering only).
CREATE INDEX "SleepEntry_userId_listOrder_idx" ON "SleepEntry" ("userId", (COALESCE("startedAt", "startedOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "SleepEntry"
  ADD CONSTRAINT "SleepEntry_ended_date" CHECK ("femme_record_partial_valid"("endedAt", "endedOn", "endedPrecision", "endedTimeZone", "endedTimeZoneSource")),
  -- an entry says something about the sleep: when it ended, how long it was, or how it was
  ADD CONSTRAINT "SleepEntry_content_required" CHECK ("endedPrecision" IS NOT NULL OR "durationMinutes" IS NOT NULL OR "quality" IS NOT NULL);
CREATE TRIGGER "SleepEntry_date_capture" BEFORE INSERT OR UPDATE ON "SleepEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('started', 'ended');

CREATE TABLE "ActivityEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "termVocabulary" VARCHAR(64),
  "termCode" VARCHAR(64),
  "termDisplay" VARCHAR(200),
  "termVersion" INTEGER,
  "termMapping" "TermMapping" NOT NULL,
  "startedAt" TIMESTAMP(3),
  "startedOn" DATE,
  "startedPrecision" "DatePrecision",
  "startedTimeZone" TEXT,
  "startedTimeZoneSource" "TimeZoneSource",
  "durationMinutes" INTEGER,
  "effort" "ActivityEffort",
  "note" TEXT,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityEntry_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ActivityEntry" ADD CONSTRAINT "ActivityEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivityEntry"
  ADD CONSTRAINT "ActivityEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "ActivityEntry_started_required" CHECK ("startedPrecision" IS NOT NULL),
  ADD CONSTRAINT "ActivityEntry_started_date" CHECK ("femme_record_partial_valid"("startedAt", "startedOn", "startedPrecision", "startedTimeZone", "startedTimeZoneSource")),
  ADD CONSTRAINT "ActivityEntry_duration_range" CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 1 AND 10080),
  ADD CONSTRAINT "ActivityEntry_note_length" CHECK ("note" IS NULL OR char_length("note") <= 2000);
CREATE TRIGGER "ActivityEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "ActivityEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "ActivityEntry_revision_capture" BEFORE UPDATE ON "ActivityEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "ActivityEntry_revision_cleanup" AFTER DELETE ON "ActivityEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "ActivityEntry_finding_stale" AFTER INSERT OR DELETE ON "ActivityEntry" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();
-- List order: newest first; a period by its start; an UNKNOWN time by when the entry was saved (ordering only).
CREATE INDEX "ActivityEntry_userId_listOrder_idx" ON "ActivityEntry" ("userId", (COALESCE("startedAt", "startedOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "ActivityEntry"
  ADD CONSTRAINT "ActivityEntry_name_length" CHECK (char_length(btrim("name")) BETWEEN 1 AND 160),
  -- every entry is new: it was either matched to a term or checked and found to match none
  ADD CONSTRAINT "ActivityEntry_term_mapping_check" CHECK (
    ("termMapping" = 'MAPPED' AND "termVocabulary" IS NOT NULL AND "termCode" IS NOT NULL AND "termDisplay" IS NOT NULL AND "termVersion" IS NOT NULL)
    OR ("termMapping" = 'UNMAPPED' AND "termVocabulary" IS NULL AND "termCode" IS NULL AND "termDisplay" IS NULL AND "termVersion" IS NULL));
CREATE TRIGGER "ActivityEntry_date_capture" BEFORE INSERT OR UPDATE ON "ActivityEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('started');

-- The findings staleness lists name every revisioned record table. Listing a table lets a change to it mark a dependent
-- finding stale; it grants no use: these records are denied to finding generation (ADR-050) and no analysis reads them.
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
