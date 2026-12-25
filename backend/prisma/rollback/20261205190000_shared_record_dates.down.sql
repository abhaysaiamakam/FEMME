-- Rollback for 20261205190000_shared_record_dates (M1.5 stage C).
-- Refuses (changing nothing) once anything exists that the previous schema
-- cannot hold without loss: a calendar or UNKNOWN date, a captured time zone,
-- an end date, a category or a HOSPITAL_ADMISSION event, in the records or in
-- their revision snapshots. Otherwise every instant is still in its original
-- column, so dropping the new columns is lossless. Run in one transaction.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "HealthEvent"
             WHERE "type"::text = 'HOSPITAL_ADMISSION' OR "category" IS NOT NULL OR "endedPrecision" IS NOT NULL
                OR "occurredPrecision" IS DISTINCT FROM 'DATETIME' OR "occurredTimeZoneSource" IS DISTINCT FROM 'NOT_CAPTURED') THEN
    RAISE EXCEPTION 'Rollback refused: health events use stage C dates, categories or types';
  END IF;
  IF EXISTS (SELECT 1 FROM "MedicalCondition"
             WHERE ("diagnosedPrecision" IS NOT NULL AND ("diagnosedPrecision" <> 'DATETIME' OR "diagnosedTimeZoneSource" <> 'NOT_CAPTURED'))
                OR ("resolvedPrecision" IS NOT NULL AND ("resolvedPrecision" <> 'DATETIME' OR "resolvedTimeZoneSource" <> 'NOT_CAPTURED'))) THEN
    RAISE EXCEPTION 'Rollback refused: conditions use stage C dates';
  END IF;
  IF EXISTS (SELECT 1 FROM "RecordRevision" r
             WHERE r."recordTable" IN ('HealthEvent', 'MedicalCondition') AND (
                   r."snapshot" ->> 'type' = 'HOSPITAL_ADMISSION' OR r."snapshot" ->> 'category' IS NOT NULL
                OR r."snapshot" ->> 'endedPrecision' IS NOT NULL
                OR COALESCE(r."snapshot" ->> 'occurredPrecision', 'DATETIME') <> 'DATETIME'
                OR COALESCE(r."snapshot" ->> 'diagnosedPrecision', 'DATETIME') <> 'DATETIME'
                OR COALESCE(r."snapshot" ->> 'resolvedPrecision', 'DATETIME') <> 'DATETIME'
                OR COALESCE(r."snapshot" ->> 'occurredTimeZoneSource', 'NOT_CAPTURED') <> 'NOT_CAPTURED'
                OR COALESCE(r."snapshot" ->> 'diagnosedTimeZoneSource', 'NOT_CAPTURED') <> 'NOT_CAPTURED'
                OR COALESCE(r."snapshot" ->> 'resolvedTimeZoneSource', 'NOT_CAPTURED') <> 'NOT_CAPTURED')) THEN
    RAISE EXCEPTION 'Rollback refused: revision history holds stage C dates, categories or types';
  END IF;
END $$;

-- Restore the stage B medical-history assertion functions.
CREATE OR REPLACE FUNCTION "femme_section_has_contradicting_entry"(user_id text, target_section "ProfileSection") RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE target_section
    WHEN 'ALLERGIES' THEN EXISTS (SELECT 1 FROM "Allergy" WHERE "userId" = user_id AND "clinicalStatus" = 'ACTIVE')
    WHEN 'PREGNANCIES' THEN EXISTS (SELECT 1 FROM "Pregnancy" WHERE "userId" = user_id)
    WHEN 'CONTRACEPTION' THEN EXISTS (SELECT 1 FROM "ContraceptionPeriod" WHERE "userId" = user_id)
    WHEN 'FAMILY_HISTORY' THEN EXISTS (SELECT 1 FROM "FamilyHistoryEntry" WHERE "userId" = user_id)
    WHEN 'MEDICAL_HISTORY' THEN EXISTS (SELECT 1 FROM "MedicalCondition" WHERE "userId" = user_id)
                             OR EXISTS (SELECT 1 FROM "HealthEvent" WHERE "userId" = user_id AND "type" IN ('PROCEDURE', 'TREATMENT'))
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
    any_entry := row_json ->> 'type' IN ('PROCEDURE', 'TREATMENT');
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

DROP TRIGGER "HealthEvent_date_capture" ON "HealthEvent";
DROP TRIGGER "MedicalCondition_date_capture" ON "MedicalCondition";
DROP FUNCTION "femme_record_date_capture"();

ALTER TABLE "HealthEvent"
  DROP CONSTRAINT "HealthEvent_occurred_required",
  DROP CONSTRAINT "HealthEvent_occurred_date",
  DROP CONSTRAINT "HealthEvent_ended_date",
  DROP CONSTRAINT "HealthEvent_end_types",
  DROP CONSTRAINT "HealthEvent_order";
ALTER TABLE "MedicalCondition"
  DROP CONSTRAINT "MedicalCondition_diagnosed_date",
  DROP CONSTRAINT "MedicalCondition_resolved_date",
  DROP CONSTRAINT "MedicalCondition_order";
DROP FUNCTION "femme_partial_range_reversed"(timestamp, date, "DatePrecision", timestamp, date, "DatePrecision");
DROP FUNCTION "femme_partial_date_latest"(timestamp, date, "DatePrecision");
DROP FUNCTION "femme_partial_date_earliest"(timestamp, date, "DatePrecision");
DROP FUNCTION "femme_partial_date_columns_valid"(timestamp, date, "DatePrecision", text, "TimeZoneSource");

ALTER TABLE "HealthEvent"
  DROP COLUMN "category",
  DROP COLUMN "occurredOn", DROP COLUMN "occurredPrecision", DROP COLUMN "occurredTimeZone", DROP COLUMN "occurredTimeZoneSource",
  DROP COLUMN "endedAt", DROP COLUMN "endedOn", DROP COLUMN "endedPrecision", DROP COLUMN "endedTimeZone", DROP COLUMN "endedTimeZoneSource";
ALTER TABLE "HealthEvent" ALTER COLUMN "occurredAt" SET NOT NULL;
ALTER TABLE "MedicalCondition"
  DROP COLUMN "diagnosedOn", DROP COLUMN "diagnosedPrecision", DROP COLUMN "diagnosedTimeZone", DROP COLUMN "diagnosedTimeZoneSource",
  DROP COLUMN "resolvedOn", DROP COLUMN "resolvedPrecision", DROP COLUMN "resolvedTimeZone", DROP COLUMN "resolvedTimeZoneSource";

DROP TYPE "HealthEventCategory";
DROP TYPE "TimeZoneSource";

-- HealthEventType without HOSPITAL_ADMISSION. The section-entry trigger names
-- the column (UPDATE OF "type"), so it is recreated around the type change.
DROP TRIGGER "HealthEvent_section_entry" ON "HealthEvent";
ALTER TYPE "HealthEventType" RENAME TO "HealthEventType_stage_c";
CREATE TYPE "HealthEventType" AS ENUM ('SYMPTOM', 'DIAGNOSIS', 'TREATMENT', 'MEDICATION', 'LAB_RESULT', 'APPOINTMENT', 'PROCEDURE', 'LIFESTYLE', 'OTHER');
ALTER TABLE "HealthEvent" ALTER COLUMN "type" TYPE "HealthEventType" USING "type"::text::"HealthEventType";
DROP TYPE "HealthEventType_stage_c";
CREATE TRIGGER "HealthEvent_section_entry" AFTER INSERT OR UPDATE OF "type" ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('MEDICAL_HISTORY');

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205190000_shared_record_dates';

COMMIT;
