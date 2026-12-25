-- M2.8 stage B (HDF-029, HDF-017; ADR-046): partial dates on medications, laboratory results and documents.
-- Additive: four nullable columns per logical date. The existing instant columns keep their names and now hold DATETIME
-- values only. Backfill: every existing instant becomes DATETIME with NOT_CAPTURED and is **not moved**; a missing date is
-- left exactly as it was (no precision: "never captured", owner decision D6), never turned into a stated UNKNOWN.
-- A schema change, not an edit of her record: revision capture (and the document staleness trigger) are disabled inside
-- the migration, as in M1.5.

BEGIN;
ALTER TABLE "Medication"
  ADD COLUMN "prescribedOn" DATE, ADD COLUMN "prescribedPrecision" "DatePrecision", ADD COLUMN "prescribedTimeZone" TEXT, ADD COLUMN "prescribedTimeZoneSource" "TimeZoneSource",
  ADD COLUMN "startedOn" DATE, ADD COLUMN "startedPrecision" "DatePrecision", ADD COLUMN "startedTimeZone" TEXT, ADD COLUMN "startedTimeZoneSource" "TimeZoneSource",
  ADD COLUMN "endedOn" DATE, ADD COLUMN "endedPrecision" "DatePrecision", ADD COLUMN "endedTimeZone" TEXT, ADD COLUMN "endedTimeZoneSource" "TimeZoneSource";
ALTER TABLE "LaboratoryResult"
  ADD COLUMN "collectedOn" DATE, ADD COLUMN "collectedPrecision" "DatePrecision", ADD COLUMN "collectedTimeZone" TEXT, ADD COLUMN "collectedTimeZoneSource" "TimeZoneSource",
  ADD COLUMN "reportedOn" DATE, ADD COLUMN "reportedPrecision" "DatePrecision", ADD COLUMN "reportedTimeZone" TEXT, ADD COLUMN "reportedTimeZoneSource" "TimeZoneSource";
ALTER TABLE "MedicalDocument"
  ADD COLUMN "documentOn" DATE, ADD COLUMN "documentPrecision" "DatePrecision", ADD COLUMN "documentTimeZone" TEXT, ADD COLUMN "documentTimeZoneSource" "TimeZoneSource";

ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture";
ALTER TABLE "LaboratoryResult" DISABLE TRIGGER "LaboratoryResult_revision_capture";
ALTER TABLE "MedicalDocument" DISABLE TRIGGER "MedicalDocument_finding_stale";
UPDATE "Medication" SET "prescribedPrecision" = 'DATETIME', "prescribedTimeZoneSource" = 'NOT_CAPTURED' WHERE "prescribedAt" IS NOT NULL;
UPDATE "Medication" SET "startedPrecision" = 'DATETIME', "startedTimeZoneSource" = 'NOT_CAPTURED' WHERE "startedAt" IS NOT NULL;
UPDATE "Medication" SET "endedPrecision" = 'DATETIME', "endedTimeZoneSource" = 'NOT_CAPTURED' WHERE "endedAt" IS NOT NULL;
UPDATE "LaboratoryResult" SET "collectedPrecision" = 'DATETIME', "collectedTimeZoneSource" = 'NOT_CAPTURED' WHERE "collectedAt" IS NOT NULL;
UPDATE "LaboratoryResult" SET "reportedPrecision" = 'DATETIME', "reportedTimeZoneSource" = 'NOT_CAPTURED' WHERE "reportedAt" IS NOT NULL;
UPDATE "MedicalDocument" SET "documentPrecision" = 'DATETIME', "documentTimeZoneSource" = 'NOT_CAPTURED' WHERE "documentDate" IS NOT NULL;

ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture";
ALTER TABLE "LaboratoryResult" ENABLE TRIGGER "LaboratoryResult_revision_capture";
ALTER TABLE "MedicalDocument" ENABLE TRIGGER "MedicalDocument_finding_stale";

-- The same rules as "femme_partial_date_columns_valid" (M1.5), except that an instant has no lower year bound: these
-- columns accepted any instant before this migration, and no existing value may be refused. A calendar period entered
-- from now on still starts in 1900 or later.
CREATE FUNCTION "femme_record_partial_valid"(at timestamp, d date, p "DatePrecision", zone text, src "TimeZoneSource") RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p IS NULL OR p = 'UNKNOWN' THEN at IS NULL AND d IS NULL AND zone IS NULL AND src IS NULL
    WHEN p = 'DATETIME' THEN at IS NOT NULL AND d IS NULL AND src IS NOT NULL AND ((zone IS NULL) = (src = 'NOT_CAPTURED'))
                             AND (zone IS NULL OR char_length(zone) BETWEEN 1 AND 64)
    ELSE at IS NULL AND zone IS NULL AND src IS NULL AND "femme_partial_date_valid"(d, p)
  END
$$;

-- Keeps the five columns of a date consistent for any writer that sets only the instant column (TG_ARGV: field, or
-- field=instantColumn):
--  * an instant written without a precision is DATETIME with NOT_CAPTURED;
--  * clearing the instant of a DATETIME date clears the date ("never captured");
--  * writing an instant over a calendar period or UNKNOWN makes it that instant;
--  * a changed instant never keeps an old capture zone; the zone of an unchanged instant is immutable.
CREATE FUNCTION "femme_record_instant_capture"() RETURNS trigger AS $$
DECLARE
  n jsonb := to_jsonb(NEW);
  o jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  arg text; f text; at_key text; on_key text; p_key text; z_key text; s_key text;
BEGIN
  FOREACH arg IN ARRAY TG_ARGV LOOP
    f := split_part(arg, '=', 1);
    at_key := COALESCE(NULLIF(split_part(arg, '=', 2), ''), f || 'At');
    on_key := f || 'On'; p_key := f || 'Precision'; z_key := f || 'TimeZone'; s_key := f || 'TimeZoneSource';
    IF n ->> at_key IS NOT NULL AND n ->> p_key IS NULL THEN
      n := n || jsonb_build_object(p_key, 'DATETIME', z_key, NULL, s_key, 'NOT_CAPTURED');
    ELSIF TG_OP = 'UPDATE' AND (n -> at_key) IS DISTINCT FROM (o -> at_key) THEN
      IF n ->> at_key IS NULL AND n ->> p_key = 'DATETIME' AND o ->> p_key = 'DATETIME' THEN
        n := n || jsonb_build_object(p_key, NULL, z_key, NULL, s_key, NULL);
      ELSIF n ->> at_key IS NOT NULL AND n ->> p_key <> 'DATETIME' AND (n -> p_key) IS NOT DISTINCT FROM (o -> p_key) THEN
        n := n || jsonb_build_object(on_key, NULL, p_key, 'DATETIME', z_key, NULL, s_key, 'NOT_CAPTURED');
      ELSIF n ->> p_key = 'DATETIME' AND o ->> p_key = 'DATETIME'
            AND (n -> z_key, n -> s_key) IS NOT DISTINCT FROM (o -> z_key, o -> s_key) AND o ->> s_key <> 'NOT_CAPTURED' THEN
        n := n || jsonb_build_object(z_key, NULL, s_key, 'NOT_CAPTURED');
      END IF;
    ELSIF TG_OP = 'UPDATE' AND n ->> p_key = 'DATETIME' AND o ->> p_key = 'DATETIME'
          AND (n -> z_key, n -> s_key) IS DISTINCT FROM (o -> z_key, o -> s_key) THEN
      RAISE EXCEPTION 'The capture time zone of a recorded instant is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  NEW := jsonb_populate_record(NEW, n);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "Medication"
  ADD CONSTRAINT "Medication_prescribed_date" CHECK ("femme_record_partial_valid"("prescribedAt", "prescribedOn", "prescribedPrecision", "prescribedTimeZone", "prescribedTimeZoneSource")),
  ADD CONSTRAINT "Medication_started_date" CHECK ("femme_record_partial_valid"("startedAt", "startedOn", "startedPrecision", "startedTimeZone", "startedTimeZoneSource")),
  ADD CONSTRAINT "Medication_ended_date" CHECK ("femme_record_partial_valid"("endedAt", "endedOn", "endedPrecision", "endedTimeZone", "endedTimeZoneSource"));
ALTER TABLE "LaboratoryResult"
  ADD CONSTRAINT "LaboratoryResult_collected_date" CHECK ("femme_record_partial_valid"("collectedAt", "collectedOn", "collectedPrecision", "collectedTimeZone", "collectedTimeZoneSource")),
  ADD CONSTRAINT "LaboratoryResult_reported_date" CHECK ("femme_record_partial_valid"("reportedAt", "reportedOn", "reportedPrecision", "reportedTimeZone", "reportedTimeZoneSource"));
ALTER TABLE "MedicalDocument"
  ADD CONSTRAINT "MedicalDocument_document_date" CHECK ("femme_record_partial_valid"("documentDate", "documentOn", "documentPrecision", "documentTimeZone", "documentTimeZoneSource"));
CREATE TRIGGER "Medication_date_capture" BEFORE INSERT OR UPDATE ON "Medication" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('prescribed', 'started', 'ended');
CREATE TRIGGER "LaboratoryResult_date_capture" BEFORE INSERT OR UPDATE ON "LaboratoryResult" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('collected', 'reported');
CREATE TRIGGER "MedicalDocument_date_capture" BEFORE INSERT OR UPDATE ON "MedicalDocument" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('document=documentDate');

COMMIT;
