-- Rollback of 20261207140000_partial_dates_symptoms_reactions. Removes the precision columns, checks and triggers and
-- restores NOT NULL on the start instants; no instant is changed. Refused once anything the previous shape cannot hold
-- exists: a calendar period, a stated UNKNOWN or a captured zone, in a record or in a revision of one.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SymptomEntry" WHERE "startedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "startedTimeZone" IS NOT NULL OR "endedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "endedTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "MedicationReaction" WHERE "startedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "startedTimeZone" IS NOT NULL OR "endedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "endedTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "RecordRevision" WHERE ("recordTable" = 'SymptomEntry' AND ("snapshot" ->> 'startedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'startedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'SymptomEntry' AND ("snapshot" ->> 'endedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'endedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'MedicationReaction' AND ("snapshot" ->> 'startedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'startedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'MedicationReaction' AND ("snapshot" ->> 'endedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'endedTimeZone' IS NOT NULL))) THEN
    RAISE EXCEPTION 'Rollback refused: a partial date or captured zone exists that the previous shape cannot hold';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "SymptomEntry_date_capture" ON "SymptomEntry";
ALTER TABLE "SymptomEntry"
  DROP CONSTRAINT IF EXISTS "SymptomEntry_started_required",
  DROP CONSTRAINT IF EXISTS "SymptomEntry_started_date",
  DROP CONSTRAINT IF EXISTS "SymptomEntry_ended_date";
ALTER TABLE "SymptomEntry"
  ALTER COLUMN "startedAt" SET NOT NULL,
  DROP COLUMN IF EXISTS "startedOn", DROP COLUMN IF EXISTS "startedPrecision", DROP COLUMN IF EXISTS "startedTimeZone", DROP COLUMN IF EXISTS "startedTimeZoneSource",
  DROP COLUMN IF EXISTS "endedOn", DROP COLUMN IF EXISTS "endedPrecision", DROP COLUMN IF EXISTS "endedTimeZone", DROP COLUMN IF EXISTS "endedTimeZoneSource";
DROP TRIGGER IF EXISTS "MedicationReaction_date_capture" ON "MedicationReaction";
ALTER TABLE "MedicationReaction"
  DROP CONSTRAINT IF EXISTS "MedicationReaction_started_required",
  DROP CONSTRAINT IF EXISTS "MedicationReaction_started_date",
  DROP CONSTRAINT IF EXISTS "MedicationReaction_ended_date";
ALTER TABLE "MedicationReaction"
  ALTER COLUMN "startedAt" SET NOT NULL,
  DROP COLUMN IF EXISTS "startedOn", DROP COLUMN IF EXISTS "startedPrecision", DROP COLUMN IF EXISTS "startedTimeZone", DROP COLUMN IF EXISTS "startedTimeZoneSource",
  DROP COLUMN IF EXISTS "endedOn", DROP COLUMN IF EXISTS "endedPrecision", DROP COLUMN IF EXISTS "endedTimeZone", DROP COLUMN IF EXISTS "endedTimeZoneSource";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207140000_partial_dates_symptoms_reactions';
COMMIT;
