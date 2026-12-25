-- M7.3 stage C (REP-036, D3): first computation of the cycle-patterns analysis.
-- Like the cycle-prediction and fertility triggers (M7.2) a new record or a new consent asks for a first computation, but
-- only for a woman whose most recent decision on the CYCLE_INSIGHTS purpose is GRANTED: no event is written for anyone
-- who has not agreed. The job still checks consent before it reads anything (INT-005).
-- Additive: one function and five triggers; no existing table, function or trigger changes.

BEGIN;

CREATE OR REPLACE FUNCTION "femme_analysis_request_consented"() RETURNS trigger AS $$
DECLARE
  analysis text := TG_ARGV[0];
  purpose_key text := TG_ARGV[1];
  latest text;
BEGIN
  SELECT hc."status"::text INTO latest FROM "HealthConsent" hc
   WHERE hc."userId" = NEW."userId" AND hc."purposeKey" = purpose_key
   ORDER BY hc."createdAt" DESC, hc."id" DESC LIMIT 1;
  IF latest IS DISTINCT FROM 'GRANTED' THEN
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

CREATE TRIGGER "CycleRecord_cycle_patterns_request" AFTER INSERT ON "CycleRecord"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request_consented"('cycle-patterns', 'CYCLE_INSIGHTS');
CREATE TRIGGER "ReproductiveObservation_cycle_patterns_request" AFTER INSERT ON "ReproductiveObservation"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request_consented"('cycle-patterns', 'CYCLE_INSIGHTS');
CREATE TRIGGER "Pregnancy_cycle_patterns_request" AFTER INSERT ON "Pregnancy"
  FOR EACH ROW EXECUTE FUNCTION "femme_analysis_request_consented"('cycle-patterns', 'CYCLE_INSIGHTS');
CREATE TRIGGER "HealthConsent_cycle_patterns_request" AFTER INSERT ON "HealthConsent"
  FOR EACH ROW WHEN (NEW."status" = 'GRANTED' AND NEW."purposeKey" = 'CYCLE_INSIGHTS')
  EXECUTE FUNCTION "femme_analysis_request_consented"('cycle-patterns', 'CYCLE_INSIGHTS');

COMMIT;
