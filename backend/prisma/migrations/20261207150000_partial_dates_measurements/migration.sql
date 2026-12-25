-- M2.8 stage D (HDF-029, HDF-017; ADR-046): partial dates on measurements.
-- Additive columns; "measuredAt" stops being NOT NULL because a reading may now be dated to a day, month, year or a stated
-- UNKNOWN. A time is still always stated: its precision is required. Backfill: every existing instant becomes DATETIME with
-- NOT_CAPTURED and is **not moved**. A schema change, not an edit of her record: revision capture is disabled inside the
-- migration (no revision, no staleness), as in M1.5. The blood-pressure pair rule now requires both readings to carry the
-- same date in every column, not only the same instant.

BEGIN;

ALTER TABLE "Measurement"
  ALTER COLUMN "measuredAt" DROP NOT NULL,
  ADD COLUMN "measuredOn" DATE, ADD COLUMN "measuredPrecision" "DatePrecision", ADD COLUMN "measuredTimeZone" TEXT, ADD COLUMN "measuredTimeZoneSource" "TimeZoneSource";

ALTER TABLE "Measurement" DISABLE TRIGGER "Measurement_revision_capture";
UPDATE "Measurement" SET "measuredPrecision" = 'DATETIME', "measuredTimeZoneSource" = 'NOT_CAPTURED' WHERE "measuredAt" IS NOT NULL;
-- deferred constraint triggers (blood-pressure pairing) queued by the update run now, so the table can be altered again
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
ALTER TABLE "Measurement" ENABLE TRIGGER "Measurement_revision_capture";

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
           AND count(DISTINCT ("userId", "measuredAt", "measuredOn", "measuredPrecision", "measuredTimeZone", "measuredTimeZoneSource", lower(btrim("unit")), "source", "verification", "inputChannel")) = 1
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
  ADD CONSTRAINT "Measurement_measured_required" CHECK ("measuredPrecision" IS NOT NULL),
  ADD CONSTRAINT "Measurement_measured_date" CHECK ("femme_record_partial_valid"("measuredAt", "measuredOn", "measuredPrecision", "measuredTimeZone", "measuredTimeZoneSource"));
CREATE TRIGGER "Measurement_date_capture" BEFORE INSERT OR UPDATE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('measured');

-- List order: newest first; a period by its start; an UNKNOWN time by when the reading was saved (ordering only).
CREATE INDEX "Measurement_userId_listOrder_idx" ON "Measurement" ("userId", (COALESCE("measuredAt", "measuredOn"::timestamp, "createdAt")) DESC, "id" DESC);
CREATE INDEX "Measurement_userId_type_listOrder_idx" ON "Measurement" ("userId", "type", (COALESCE("measuredAt", "measuredOn"::timestamp, "createdAt")) DESC, "id" DESC);

COMMIT;
