-- Rollback of 20261207150000_partial_dates_measurements. Removes the precision columns, checks, trigger and indexes,
-- restores NOT NULL and the previous blood-pressure pair rule; no instant is changed. Refused once anything the previous
-- shape cannot hold exists: a calendar period, a stated UNKNOWN or a captured zone, in a reading or in a revision of one.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Measurement" WHERE "measuredPrecision" IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "measuredTimeZone" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "RecordRevision" WHERE "recordTable" = 'Measurement' AND ("snapshot" ->> 'measuredPrecision' IN ('DAY', 'MONTH', 'YEAR', 'UNKNOWN') OR "snapshot" ->> 'measuredTimeZone' IS NOT NULL)) THEN
    RAISE EXCEPTION 'Rollback refused: a partial date or captured zone exists that the previous shape cannot hold';
  END IF;
END $$;
DROP INDEX IF EXISTS "Measurement_userId_listOrder_idx";
DROP INDEX IF EXISTS "Measurement_userId_type_listOrder_idx";
DROP TRIGGER IF EXISTS "Measurement_date_capture" ON "Measurement";
ALTER TABLE "Measurement" DROP CONSTRAINT IF EXISTS "Measurement_measured_required", DROP CONSTRAINT IF EXISTS "Measurement_measured_date";
CREATE OR REPLACE FUNCTION "femme_blood_pressure_pair_check"() RETURNS trigger AS $$
DECLARE
  pairing text;
  rows_in_pair int;
  consistent boolean;
BEGIN
  FOREACH pairing IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'DELETE' THEN NEW."pairingId" END,
    CASE WHEN TG_OP <> 'INSERT' THEN OLD."pairingId" END
  ] LOOP
    CONTINUE WHEN pairing IS NULL;

    SELECT count(*),
           count(*) = 2
           AND count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_SYSTOLIC') = 1
           AND count(*) FILTER (WHERE "type" = 'BLOOD_PRESSURE_DIASTOLIC') = 1
           AND count(DISTINCT ("userId", "measuredAt", lower(btrim("unit")), "source", "verification", "inputChannel")) = 1
      INTO rows_in_pair, consistent
    FROM "Measurement" WHERE "pairingId" = pairing;

    IF rows_in_pair > 0 AND NOT consistent THEN
      RAISE EXCEPTION 'Blood-pressure pair % must hold one systolic and one diastolic reading with the same owner, time, unit and provenance', pairing
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
ALTER TABLE "Measurement"
  ALTER COLUMN "measuredAt" SET NOT NULL,
  DROP COLUMN IF EXISTS "measuredOn", DROP COLUMN IF EXISTS "measuredPrecision", DROP COLUMN IF EXISTS "measuredTimeZone", DROP COLUMN IF EXISTS "measuredTimeZoneSource";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207150000_partial_dates_measurements';
COMMIT;
