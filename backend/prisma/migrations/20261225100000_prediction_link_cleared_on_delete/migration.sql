-- A woman could not delete the period her estimate was counted from: the foreign key clears "cycleRecordId"
-- (ON DELETE SET NULL), and the guard of 20261206150000 refused every update of a projected prediction.
-- The guard now accepts exactly that one change: the link becomes null, nothing else differs, and the period is
-- already gone. A projected prediction still never changes in any other way. No data is changed.
BEGIN;

CREATE OR REPLACE FUNCTION "femme_cycle_prediction_projection_guard"() RETURNS trigger AS $$
DECLARE
  parent "Finding"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."findingId" IS NOT NULL THEN
      IF OLD."cycleRecordId" IS NOT NULL AND NEW."cycleRecordId" IS NULL
         AND to_jsonb(NEW) - 'cycleRecordId' = to_jsonb(OLD) - 'cycleRecordId'
         AND NOT EXISTS (SELECT 1 FROM "CycleRecord" WHERE "id" = OLD."cycleRecordId") THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'A prediction projected from a finding never changes' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."findingId" IS NOT NULL THEN
      RAISE EXCEPTION 'A prediction cannot be attached to a finding after it was written' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."findingId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO parent FROM "Finding" WHERE "id" = NEW."findingId";
  IF NOT FOUND OR parent."userId" <> NEW."userId" THEN
    RAISE EXCEPTION 'A prediction belongs to its finding''s owner' USING ERRCODE = 'check_violation';
  END IF;
  IF parent."status" <> 'CURRENT' THEN
    RAISE EXCEPTION 'A prediction is projected only from a current finding' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
