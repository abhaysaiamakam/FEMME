-- M7.2 Reproductive analysis service and prediction jobs (REP-030, REP-039, INT-005; plan D10, D11).
-- Additive. A prediction becomes a projection of a finding (so its currency is the finding's), and a database
-- trigger asks for a first computation when a woman has no current finding yet (a new cycle record, a new
-- pregnancy or contraception record, or a CYCLE_PREDICTION consent grant). Staleness of existing findings is
-- already handled by the M7.1 triggers.
BEGIN;

ALTER TABLE "CyclePrediction" ADD COLUMN "findingId" TEXT;
CREATE INDEX "CyclePrediction_findingId_idx" ON "CyclePrediction"("findingId");
ALTER TABLE "CyclePrediction" ADD CONSTRAINT "CyclePrediction_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CyclePrediction" ADD CONSTRAINT "CyclePrediction_finding_system_only" CHECK ("findingId" IS NULL OR ("source" = 'SYSTEM_GENERATED' AND "verification" = 'UNVERIFIED' AND "inputChannel" = 'SYSTEM'));

-- A prediction projected from a finding belongs to the finding's owner, only to a finding that is current when
-- it is written, and never changes afterwards (a recalculation writes new rows and the old finding is superseded).
CREATE FUNCTION "femme_cycle_prediction_projection_guard"() RETURNS trigger AS $$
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

CREATE TRIGGER "CyclePrediction_projection_guard" BEFORE INSERT OR UPDATE ON "CyclePrediction"
  FOR EACH ROW EXECUTE FUNCTION "femme_cycle_prediction_projection_guard"();

-- First computation (plan D11): the owner has no CURRENT finding of the analysis, so ask for one. One event per
-- owner, analysis and minute (duplicate prevention); the job recomputes from the latest data and does nothing if
-- a current finding appeared meanwhile.
CREATE FUNCTION "femme_analysis_request"() RETURNS trigger AS $$
DECLARE
  analysis text := TG_ARGV[0];
BEGIN
  IF EXISTS (SELECT 1 FROM "Finding" WHERE "userId" = NEW."userId" AND "analysisKey" = analysis AND "status" = 'CURRENT') THEN
    RETURN NULL;
  END IF;
  INSERT INTO "OutboxEvent" ("id", "type", "dedupeKey", "payload", "updatedAt")
  VALUES ('obx_' || replace(gen_random_uuid()::text, '-', ''), 'analysis.requested',
          NEW."userId" || '-' || analysis || '-' || to_char(now(), 'YYYYMMDDHH24MI'),
          jsonb_build_object('userId', NEW."userId", 'analysisKey', analysis), now())
  ON CONFLICT ("type", "dedupeKey") DO NOTHING;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CycleRecord_cycle_prediction_request" AFTER INSERT ON "CycleRecord"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('cycle-prediction');
CREATE TRIGGER "Pregnancy_cycle_prediction_request" AFTER INSERT ON "Pregnancy"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('cycle-prediction');
CREATE TRIGGER "ContraceptionPeriod_cycle_prediction_request" AFTER INSERT ON "ContraceptionPeriod"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('cycle-prediction');
CREATE TRIGGER "HealthConsent_cycle_prediction_request" AFTER INSERT ON "HealthConsent"
  FOR EACH ROW WHEN (NEW."status" = 'GRANTED' AND NEW."purposeKey" = 'CYCLE_PREDICTION')
  EXECUTE FUNCTION "femme_analysis_request"('cycle-prediction');

COMMIT;
