-- Rollback of 20261207130000_partial_dates_records. Removes the precision columns, checks, triggers and functions; the
-- instant columns are untouched. Refused once anything the previous shape cannot hold exists: a calendar period, a stated
-- UNKNOWN or a captured time zone, in a record or in a revision of one.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Medication" WHERE "prescribedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "prescribedTimeZone" IS NOT NULL OR "startedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "startedTimeZone" IS NOT NULL OR "endedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "endedTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "LaboratoryResult" WHERE "collectedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "collectedTimeZone" IS NOT NULL OR "reportedPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "reportedTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "MedicalDocument" WHERE "documentPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "documentTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "RecordRevision" WHERE ("recordTable" = 'Medication' AND ("snapshot" ->> 'prescribedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'prescribedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'Medication' AND ("snapshot" ->> 'startedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'startedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'Medication' AND ("snapshot" ->> 'endedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'endedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'LaboratoryResult' AND ("snapshot" ->> 'collectedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'collectedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'LaboratoryResult' AND ("snapshot" ->> 'reportedPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'reportedTimeZone' IS NOT NULL))
       OR ("recordTable" = 'MedicalDocument' AND ("snapshot" ->> 'documentPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'documentTimeZone' IS NOT NULL))) THEN
    RAISE EXCEPTION 'Rollback refused: a partial date or captured zone exists that the previous shape cannot hold';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "Medication_date_capture" ON "Medication";
ALTER TABLE "Medication"
  DROP CONSTRAINT IF EXISTS "Medication_prescribed_date",
  DROP CONSTRAINT IF EXISTS "Medication_started_date",
  DROP CONSTRAINT IF EXISTS "Medication_ended_date";
ALTER TABLE "Medication"
  DROP COLUMN IF EXISTS "prescribedOn", DROP COLUMN IF EXISTS "prescribedPrecision", DROP COLUMN IF EXISTS "prescribedTimeZone", DROP COLUMN IF EXISTS "prescribedTimeZoneSource",
  DROP COLUMN IF EXISTS "startedOn", DROP COLUMN IF EXISTS "startedPrecision", DROP COLUMN IF EXISTS "startedTimeZone", DROP COLUMN IF EXISTS "startedTimeZoneSource",
  DROP COLUMN IF EXISTS "endedOn", DROP COLUMN IF EXISTS "endedPrecision", DROP COLUMN IF EXISTS "endedTimeZone", DROP COLUMN IF EXISTS "endedTimeZoneSource";
DROP TRIGGER IF EXISTS "LaboratoryResult_date_capture" ON "LaboratoryResult";
ALTER TABLE "LaboratoryResult"
  DROP CONSTRAINT IF EXISTS "LaboratoryResult_collected_date",
  DROP CONSTRAINT IF EXISTS "LaboratoryResult_reported_date";
ALTER TABLE "LaboratoryResult"
  DROP COLUMN IF EXISTS "collectedOn", DROP COLUMN IF EXISTS "collectedPrecision", DROP COLUMN IF EXISTS "collectedTimeZone", DROP COLUMN IF EXISTS "collectedTimeZoneSource",
  DROP COLUMN IF EXISTS "reportedOn", DROP COLUMN IF EXISTS "reportedPrecision", DROP COLUMN IF EXISTS "reportedTimeZone", DROP COLUMN IF EXISTS "reportedTimeZoneSource";
DROP TRIGGER IF EXISTS "MedicalDocument_date_capture" ON "MedicalDocument";
ALTER TABLE "MedicalDocument"
  DROP CONSTRAINT IF EXISTS "MedicalDocument_document_date";
ALTER TABLE "MedicalDocument"
  DROP COLUMN IF EXISTS "documentOn", DROP COLUMN IF EXISTS "documentPrecision", DROP COLUMN IF EXISTS "documentTimeZone", DROP COLUMN IF EXISTS "documentTimeZoneSource";
DROP FUNCTION IF EXISTS "femme_record_instant_capture"();
DROP FUNCTION IF EXISTS "femme_record_partial_valid"(timestamp, date, "DatePrecision", text, "TimeZoneSource");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207130000_partial_dates_records';
COMMIT;
