-- M7.2 stage D (REP-040): first-computation requests for the fertility analysis. Additive.
-- The request function now accepts an optional rule key: no request is written unless a rule of that key has an
-- APPROVED version, so while fertility estimates are inactive (no reviewed rule) nothing is queued for them.
BEGIN;

CREATE OR REPLACE FUNCTION "femme_analysis_request"() RETURNS trigger AS $$
DECLARE
  analysis text := TG_ARGV[0];
BEGIN
  IF TG_NARGS >= 2 AND NOT EXISTS (
       SELECT 1 FROM "RuleVersion" rv JOIN "RuleDefinition" rd ON rd."id" = rv."ruleDefinitionId"
       WHERE rd."key" = TG_ARGV[1] AND rv."status" = 'APPROVED') THEN
    RETURN NULL;
  END IF;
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

CREATE TRIGGER "CycleRecord_fertility_estimate_request" AFTER INSERT ON "CycleRecord"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('fertility-estimate', 'fertility-method-parameters');
CREATE TRIGGER "ReproductiveObservation_fertility_estimate_request" AFTER INSERT ON "ReproductiveObservation"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('fertility-estimate', 'fertility-method-parameters');
CREATE TRIGGER "Pregnancy_fertility_estimate_request" AFTER INSERT ON "Pregnancy"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('fertility-estimate', 'fertility-method-parameters');
CREATE TRIGGER "ContraceptionPeriod_fertility_estimate_request" AFTER INSERT ON "ContraceptionPeriod"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request"('fertility-estimate', 'fertility-method-parameters');
CREATE TRIGGER "HealthConsent_fertility_estimate_request" AFTER INSERT ON "HealthConsent"
  FOR EACH ROW WHEN (NEW."status" = 'GRANTED' AND NEW."purposeKey" = 'CYCLE_PREDICTION')
  EXECUTE FUNCTION "femme_analysis_request"('fertility-estimate', 'fertility-method-parameters');

COMMIT;
