-- M1.5 stage C (plan §3.1, §4, ADR-046): partial dates on the shared condition
-- and health-event records, hospital admissions with an optional end, and the
-- gynaecological/obstetric event category (OD-1).
--
-- Additive for existing rows: every existing instant becomes DATETIME with
-- capture zone NOT_CAPTURED (plan §4.2a.5); no date is imputed or reinterpreted.
-- HealthEvent.occurredAt becomes nullable because it now holds the instant only
-- for DATETIME (plan §4.3); occurredPrecision is required by CHECK.
-- New enum values are compared as text inside this transaction.
BEGIN;

-- CreateEnum
CREATE TYPE "TimeZoneSource" AS ENUM ('REQUEST', 'PREFERENCE', 'NOT_CAPTURED');

-- CreateEnum
CREATE TYPE "HealthEventCategory" AS ENUM ('GYNAECOLOGICAL', 'OBSTETRIC');

-- AlterEnum
ALTER TYPE "HealthEventType" ADD VALUE 'HOSPITAL_ADMISSION';

-- AlterTable
ALTER TABLE "HealthEvent" ADD COLUMN     "category" "HealthEventCategory",
ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "endedOn" DATE,
ADD COLUMN     "endedPrecision" "DatePrecision",
ADD COLUMN     "endedTimeZone" TEXT,
ADD COLUMN     "endedTimeZoneSource" "TimeZoneSource",
ADD COLUMN     "occurredOn" DATE,
ADD COLUMN     "occurredPrecision" "DatePrecision",
ADD COLUMN     "occurredTimeZone" TEXT,
ADD COLUMN     "occurredTimeZoneSource" "TimeZoneSource",
ALTER COLUMN "occurredAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "MedicalCondition" ADD COLUMN     "diagnosedOn" DATE,
ADD COLUMN     "diagnosedPrecision" "DatePrecision",
ADD COLUMN     "diagnosedTimeZone" TEXT,
ADD COLUMN     "diagnosedTimeZoneSource" "TimeZoneSource",
ADD COLUMN     "resolvedOn" DATE,
ADD COLUMN     "resolvedPrecision" "DatePrecision",
ADD COLUMN     "resolvedTimeZone" TEXT,
ADD COLUMN     "resolvedTimeZoneSource" "TimeZoneSource";

-- ---------------------------------------------------------------------------
-- Backfill (no revision: a schema change, not an edit of her record)
-- ---------------------------------------------------------------------------
ALTER TABLE "HealthEvent" DISABLE TRIGGER "HealthEvent_revision_capture";
ALTER TABLE "MedicalCondition" DISABLE TRIGGER "MedicalCondition_revision_capture";
UPDATE "HealthEvent" SET "occurredPrecision" = 'DATETIME', "occurredTimeZoneSource" = 'NOT_CAPTURED';
UPDATE "MedicalCondition" SET "diagnosedPrecision" = 'DATETIME', "diagnosedTimeZoneSource" = 'NOT_CAPTURED' WHERE "diagnosedAt" IS NOT NULL;
UPDATE "MedicalCondition" SET "resolvedPrecision" = 'DATETIME', "resolvedTimeZoneSource" = 'NOT_CAPTURED' WHERE "resolvedAt" IS NOT NULL;
ALTER TABLE "HealthEvent" ENABLE TRIGGER "HealthEvent_revision_capture";
ALTER TABLE "MedicalCondition" ENABLE TRIGGER "MedicalCondition_revision_capture";

-- ---------------------------------------------------------------------------
-- Partial-date integrity (plan §4.1)
-- ---------------------------------------------------------------------------
-- One partial date in its columns: a value requires a precision; exactly the
-- column matching the precision is set; calendar alignment and year >= 1900
-- (femme_partial_date_valid, stage B); DATETIME requires a capture source and
-- a zone exactly when the source is not NOT_CAPTURED.
CREATE FUNCTION "femme_partial_date_columns_valid"(at timestamp, d date, p "DatePrecision", zone text, src "TimeZoneSource") RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p IS NULL OR p = 'UNKNOWN' THEN at IS NULL AND d IS NULL AND zone IS NULL AND src IS NULL
    WHEN p = 'DATETIME' THEN at IS NOT NULL AND d IS NULL AND at >= TIMESTAMP '1900-01-01'
                             AND src IS NOT NULL AND ((zone IS NULL) = (src = 'NOT_CAPTURED'))
                             AND (zone IS NULL OR char_length(zone) BETWEEN 1 AND 64)
    ELSE at IS NULL AND zone IS NULL AND src IS NULL AND "femme_partial_date_valid"(d, p)
  END
$$;

-- Widest instant range of a partial date when no zone is known (plan §4.2):
-- an instant is itself; a calendar period runs from its start at UTC+14 to its
-- end at UTC-12. NULL for not provided or UNKNOWN.
CREATE FUNCTION "femme_partial_date_earliest"(at timestamp, d date, p "DatePrecision") RETURNS timestamp
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN p = 'DATETIME' THEN at WHEN p IN ('DAY', 'MONTH', 'YEAR') THEN d - interval '14 hours' END
$$;
CREATE FUNCTION "femme_partial_date_latest"(at timestamp, d date, p "DatePrecision") RETURNS timestamp
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN p = 'DATETIME' THEN at WHEN p IN ('DAY', 'MONTH', 'YEAR') THEN "femme_partial_date_end"(d, p) + interval '12 hours' END
$$;

-- True only for a certain reversal. Two calendar dates compare as civil
-- periods (stage B rule); when an instant is involved, the start must begin
-- after the end can have ended in any zone.
CREATE FUNCTION "femme_partial_range_reversed"(sat timestamp, sd date, sp "DatePrecision", eat timestamp, ed date, ep "DatePrecision") RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN sp IN ('DAY', 'MONTH', 'YEAR') AND ep IN ('DAY', 'MONTH', 'YEAR') THEN "femme_partial_dates_reversed"(sd, sp, ed, ep)
    ELSE COALESCE("femme_partial_date_earliest"(sat, sd, sp) > "femme_partial_date_latest"(eat, ed, ep), false)
  END
$$;

ALTER TABLE "HealthEvent"
  ADD CONSTRAINT "HealthEvent_occurred_required" CHECK ("occurredPrecision" IS NOT NULL),
  ADD CONSTRAINT "HealthEvent_occurred_date" CHECK ("femme_partial_date_columns_valid"("occurredAt", "occurredOn", "occurredPrecision", "occurredTimeZone", "occurredTimeZoneSource")),
  ADD CONSTRAINT "HealthEvent_ended_date" CHECK ("femme_partial_date_columns_valid"("endedAt", "endedOn", "endedPrecision", "endedTimeZone", "endedTimeZoneSource")),
  ADD CONSTRAINT "HealthEvent_end_types" CHECK ("endedPrecision" IS NULL OR "type"::text IN ('HOSPITAL_ADMISSION', 'TREATMENT')),
  ADD CONSTRAINT "HealthEvent_order" CHECK (NOT "femme_partial_range_reversed"("occurredAt", "occurredOn", "occurredPrecision", "endedAt", "endedOn", "endedPrecision"));

ALTER TABLE "MedicalCondition"
  ADD CONSTRAINT "MedicalCondition_diagnosed_date" CHECK ("femme_partial_date_columns_valid"("diagnosedAt", "diagnosedOn", "diagnosedPrecision", "diagnosedTimeZone", "diagnosedTimeZoneSource")),
  ADD CONSTRAINT "MedicalCondition_resolved_date" CHECK ("femme_partial_date_columns_valid"("resolvedAt", "resolvedOn", "resolvedPrecision", "resolvedTimeZone", "resolvedTimeZoneSource")),
  ADD CONSTRAINT "MedicalCondition_order" CHECK (NOT "femme_partial_range_reversed"("diagnosedAt", "diagnosedOn", "diagnosedPrecision", "resolvedAt", "resolvedOn", "resolvedPrecision"));

-- ---------------------------------------------------------------------------
-- Capture context (plan §4.1, §4.2a). TG_ARGV = date-field prefixes.
--  * a writer that sets only the legacy instant column gets DATETIME with
--    NOT_CAPTURED, exactly as legacy rows (no zone is substituted);
--  * a new instant written without a new capture context gets NOT_CAPTURED,
--    so an old zone is never attached to a different instant;
--  * the zone and its source are immutable while the instant is unchanged.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "femme_record_date_capture"() RETURNS trigger AS $$
DECLARE
  n jsonb := to_jsonb(NEW);
  o jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  f text;
  at_key text; p_key text; z_key text; s_key text;
BEGIN
  FOREACH f IN ARRAY TG_ARGV LOOP
    at_key := f || 'At'; p_key := f || 'Precision'; z_key := f || 'TimeZone'; s_key := f || 'TimeZoneSource';
    IF n ->> at_key IS NOT NULL AND n ->> p_key IS NULL THEN
      n := n || jsonb_build_object(p_key, 'DATETIME', z_key, NULL, s_key, 'NOT_CAPTURED');
    ELSIF TG_OP = 'UPDATE' AND n ->> p_key = 'DATETIME' AND o ->> p_key = 'DATETIME' THEN
      IF (n -> at_key) IS DISTINCT FROM (o -> at_key) THEN
        IF (n -> z_key, n -> s_key) IS NOT DISTINCT FROM (o -> z_key, o -> s_key) AND o ->> s_key <> 'NOT_CAPTURED' THEN
          n := n || jsonb_build_object(z_key, NULL, s_key, 'NOT_CAPTURED');
        END IF;
      ELSIF (n -> z_key, n -> s_key) IS DISTINCT FROM (o -> z_key, o -> s_key) THEN
        RAISE EXCEPTION 'The capture time zone of a recorded instant is immutable' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;
  NEW := jsonb_populate_record(NEW, n);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "HealthEvent_date_capture" BEFORE INSERT OR UPDATE ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_record_date_capture"('occurred', 'ended');
CREATE TRIGGER "MedicalCondition_date_capture" BEFORE INSERT OR UPDATE ON "MedicalCondition" FOR EACH ROW EXECUTE FUNCTION "femme_record_date_capture"('diagnosed', 'resolved');

-- ---------------------------------------------------------------------------
-- Medical-history assertions (plan §3.8): a hospital admission is a
-- contradicting entry, like a procedure or treatment.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "femme_section_has_contradicting_entry"(user_id text, target_section "ProfileSection") RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE target_section
    WHEN 'ALLERGIES' THEN EXISTS (SELECT 1 FROM "Allergy" WHERE "userId" = user_id AND "clinicalStatus" = 'ACTIVE')
    WHEN 'PREGNANCIES' THEN EXISTS (SELECT 1 FROM "Pregnancy" WHERE "userId" = user_id)
    WHEN 'CONTRACEPTION' THEN EXISTS (SELECT 1 FROM "ContraceptionPeriod" WHERE "userId" = user_id)
    WHEN 'FAMILY_HISTORY' THEN EXISTS (SELECT 1 FROM "FamilyHistoryEntry" WHERE "userId" = user_id)
    WHEN 'MEDICAL_HISTORY' THEN EXISTS (SELECT 1 FROM "MedicalCondition" WHERE "userId" = user_id)
                             OR EXISTS (SELECT 1 FROM "HealthEvent" WHERE "userId" = user_id AND "type"::text IN ('PROCEDURE', 'TREATMENT', 'HOSPITAL_ADMISSION'))
    ELSE false
  END
$$;

CREATE OR REPLACE FUNCTION "femme_section_entry_recorded"() RETURNS trigger AS $$
DECLARE
  target_section text := TG_ARGV[0];
  row_json jsonb := to_jsonb(NEW);
  any_entry boolean;
  contradicts boolean;
BEGIN
  IF target_section = 'LIFESTYLE' THEN
    any_entry := (row_json - ARRAY['id','userId','source','verification','inputChannel','revision','lastCorrectedAt','revisionBaselineLegacy','createdAt','updatedAt'])
                 <> '{}'::jsonb AND EXISTS (SELECT 1 FROM jsonb_each(row_json - ARRAY['id','userId','source','verification','inputChannel','revision','lastCorrectedAt','revisionBaselineLegacy','createdAt','updatedAt']) e WHERE e.value <> 'null'::jsonb);
    contradicts := false;
  ELSIF target_section = 'REPRODUCTIVE_HISTORY' THEN
    any_entry := row_json ->> 'menarcheAgeYears' IS NOT NULL OR row_json ->> 'menarchePrecision' IS NOT NULL;
    contradicts := false;
  ELSIF target_section = 'ALLERGIES' THEN
    any_entry := true;
    contradicts := row_json ->> 'clinicalStatus' = 'ACTIVE';
  ELSIF target_section = 'MEDICAL_HISTORY' AND TG_TABLE_NAME = 'HealthEvent' THEN
    any_entry := row_json ->> 'type' IN ('PROCEDURE', 'TREATMENT', 'HOSPITAL_ADMISSION');
    contradicts := any_entry;
  ELSE
    any_entry := true;
    contradicts := true;
  END IF;

  IF NOT any_entry THEN
    RETURN NULL;
  END IF;

  PERFORM "femme_section_lock"(NEW."userId", target_section);
  UPDATE "ProfileSectionAssertion" SET "supersededAt" = now(), "supersededReason" = 'ENTRY_ADDED'
  WHERE "userId" = NEW."userId" AND "section" = target_section::"ProfileSection" AND "supersededAt" IS NULL
    AND ("kind" = 'PREFER_NOT_TO_SAY' OR ("kind" = 'NONE_KNOWN' AND contradicts));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMIT;
