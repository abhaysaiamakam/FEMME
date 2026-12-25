-- Reverses 20261208150000_account_erasure. Refused while an erasure is unfinished: its remaining work would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DeletionRequest" WHERE "status" IN ('REQUESTED', 'SCHEDULED', 'BLOCKED', 'EXECUTING', 'FAILED')) THEN
    RAISE EXCEPTION 'Rollback refused: unfinished erasures exist';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION "femme_audit_event_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('femme.audit_retention_purge', true) = 'on' THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND
     (to_jsonb(NEW) - 'actorId') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'actorId') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "DeletionRequest" DROP CONSTRAINT "DeletionRequest_completed_is_clean";
ALTER TABLE "DeletionRequest" DROP COLUMN "noticeEmail";
ALTER TABLE "DeletionRequest" DROP COLUMN "erasedSubjectId";
ALTER TABLE "DeletionRequest" ADD CONSTRAINT "DeletionRequest_completed_is_clean" CHECK ("status" <> 'COMPLETED' OR ("userId" IS NULL AND "requestedById" IS NULL AND cardinality("storageKeys") = 0 AND "completedAt" IS NOT NULL));

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208150000_account_erasure';

COMMIT;
