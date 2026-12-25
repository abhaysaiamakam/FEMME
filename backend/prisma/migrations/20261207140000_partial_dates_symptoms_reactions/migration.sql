-- M2.8 stage C (HDF-029, HDF-017; ADR-046): partial dates on symptoms and medication reactions.
-- Additive columns; "startedAt" stops being NOT NULL because a start may now be a day, month, year or a stated UNKNOWN. A
-- start is still always stated: its precision is required. Backfill: every existing instant becomes DATETIME with
-- NOT_CAPTURED and is **not moved**; a missing end stays "not ended". A schema change, not an edit of her record: revision
-- capture is disabled inside the migration (no revision, no staleness), as in M1.5. Reuses the functions of stage B.

BEGIN;
ALTER TABLE "SymptomEntry"
  ALTER COLUMN "startedAt" DROP NOT NULL,
  ADD COLUMN "startedOn" DATE, ADD COLUMN "startedPrecision" "DatePrecision", ADD COLUMN "startedTimeZone" TEXT, ADD COLUMN "startedTimeZoneSource" "TimeZoneSource",
  ADD COLUMN "endedOn" DATE, ADD COLUMN "endedPrecision" "DatePrecision", ADD COLUMN "endedTimeZone" TEXT, ADD COLUMN "endedTimeZoneSource" "TimeZoneSource";
ALTER TABLE "MedicationReaction"
  ALTER COLUMN "startedAt" DROP NOT NULL,
  ADD COLUMN "startedOn" DATE, ADD COLUMN "startedPrecision" "DatePrecision", ADD COLUMN "startedTimeZone" TEXT, ADD COLUMN "startedTimeZoneSource" "TimeZoneSource",
  ADD COLUMN "endedOn" DATE, ADD COLUMN "endedPrecision" "DatePrecision", ADD COLUMN "endedTimeZone" TEXT, ADD COLUMN "endedTimeZoneSource" "TimeZoneSource";

ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture";
ALTER TABLE "MedicationReaction" DISABLE TRIGGER "MedicationReaction_revision_capture";
UPDATE "SymptomEntry" SET "startedPrecision" = 'DATETIME', "startedTimeZoneSource" = 'NOT_CAPTURED' WHERE "startedAt" IS NOT NULL;
UPDATE "SymptomEntry" SET "endedPrecision" = 'DATETIME', "endedTimeZoneSource" = 'NOT_CAPTURED' WHERE "endedAt" IS NOT NULL;
UPDATE "MedicationReaction" SET "startedPrecision" = 'DATETIME', "startedTimeZoneSource" = 'NOT_CAPTURED' WHERE "startedAt" IS NOT NULL;
UPDATE "MedicationReaction" SET "endedPrecision" = 'DATETIME', "endedTimeZoneSource" = 'NOT_CAPTURED' WHERE "endedAt" IS NOT NULL;
ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture";
ALTER TABLE "MedicationReaction" ENABLE TRIGGER "MedicationReaction_revision_capture";

ALTER TABLE "SymptomEntry"
  ADD CONSTRAINT "SymptomEntry_started_required" CHECK ("startedPrecision" IS NOT NULL),
  ADD CONSTRAINT "SymptomEntry_started_date" CHECK ("femme_record_partial_valid"("startedAt", "startedOn", "startedPrecision", "startedTimeZone", "startedTimeZoneSource")),
  ADD CONSTRAINT "SymptomEntry_ended_date" CHECK ("femme_record_partial_valid"("endedAt", "endedOn", "endedPrecision", "endedTimeZone", "endedTimeZoneSource"));
CREATE TRIGGER "SymptomEntry_date_capture" BEFORE INSERT OR UPDATE ON "SymptomEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('started', 'ended');
ALTER TABLE "MedicationReaction"
  ADD CONSTRAINT "MedicationReaction_started_required" CHECK ("startedPrecision" IS NOT NULL),
  ADD CONSTRAINT "MedicationReaction_started_date" CHECK ("femme_record_partial_valid"("startedAt", "startedOn", "startedPrecision", "startedTimeZone", "startedTimeZoneSource")),
  ADD CONSTRAINT "MedicationReaction_ended_date" CHECK ("femme_record_partial_valid"("endedAt", "endedOn", "endedPrecision", "endedTimeZone", "endedTimeZoneSource"));
CREATE TRIGGER "MedicationReaction_date_capture" BEFORE INSERT OR UPDATE ON "MedicationReaction" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('started', 'ended');

COMMIT;
