-- Rollback of M7.1 migration 20261206140000_findings_store.
-- Refuses, changing nothing, once any finding, input, pin or outbox event exists:
-- derived health information and queued work are never dropped silently.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Finding")
     OR EXISTS (SELECT 1 FROM "FindingInput")
     OR EXISTS (SELECT 1 FROM "FindingRulePin")
     OR EXISTS (SELECT 1 FROM "OutboxEvent") THEN
    RAISE EXCEPTION 'Rollback refused: findings or outbox rows exist (M7.1 plan §6)';
  END IF;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY "femme_finding_revisioned_tables"() || "femme_finding_unrevisioned_tables"() LOOP
    EXECUTE format('DROP TRIGGER %I ON %I', t || '_finding_stale', t);
  END LOOP;
END $$;
DROP TRIGGER "RecordRevision_finding_stale" ON "RecordRevision";

DROP TABLE "FindingRulePin";
DROP TABLE "FindingInput";
DROP TABLE "Finding";
DROP TABLE "OutboxEvent";

DROP FUNCTION "femme_finding_stale_on_change"();
DROP FUNCTION "femme_finding_stale_on_revision"();
DROP FUNCTION "femme_finding_mark_stale"(text, text, text);
DROP FUNCTION "femme_finding_commit_check"();
DROP FUNCTION "femme_finding_record_fingerprint"(text, text, text);
DROP FUNCTION "femme_finding_table_fingerprint"(text, text);
DROP FUNCTION "femme_finding_pin_guard"();
DROP FUNCTION "femme_finding_input_guard"();
DROP FUNCTION "femme_finding_guard"();
DROP FUNCTION "femme_outbox_event_guard"();
DROP FUNCTION "femme_outbox_payload_is_ids"(jsonb);
DROP FUNCTION "femme_finding_unrevisioned_tables"();
DROP FUNCTION "femme_finding_revisioned_tables"();
DROP TYPE "OutboxEventStatus";
DROP TYPE "FindingStatus";
DROP TYPE "FindingOutcome";
DROP TYPE "FindingContentClass";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206140000_findings_store';

COMMIT;
