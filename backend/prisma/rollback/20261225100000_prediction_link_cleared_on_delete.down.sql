-- Rollback of 20261225100000_prediction_link_cleared_on_delete: the guard of 20261206150000 again, which refuses every update.
-- No data is changed. Links already cleared stay cleared. Does nothing once the prediction projection itself has been rolled back.
DO $rollback$
BEGIN
  IF to_regproc('"femme_cycle_prediction_projection_guard"') IS NULL THEN RETURN; END IF;
  EXECUTE $guard$
CREATE OR REPLACE FUNCTION "femme_cycle_prediction_projection_guard"() RETURNS trigger AS $$
DECLARE
  parent "Finding"%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."findingId" IS NOT NULL THEN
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
  $guard$;
END $rollback$;
