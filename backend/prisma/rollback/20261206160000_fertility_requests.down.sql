-- Rollback of M7.2 migration 20261206160000_fertility_requests: drops the fertility request triggers and restores
-- the request function to its first form. Queued events are left alone (the worker treats an unknown analysis as a no-op).
BEGIN;

DROP TRIGGER "HealthConsent_fertility_estimate_request" ON "HealthConsent";
DROP TRIGGER "ContraceptionPeriod_fertility_estimate_request" ON "ContraceptionPeriod";
DROP TRIGGER "Pregnancy_fertility_estimate_request" ON "Pregnancy";
DROP TRIGGER "ReproductiveObservation_fertility_estimate_request" ON "ReproductiveObservation";
DROP TRIGGER "CycleRecord_fertility_estimate_request" ON "CycleRecord";

CREATE OR REPLACE FUNCTION "femme_analysis_request"() RETURNS trigger AS $$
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

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206160000_fertility_requests';

COMMIT;
