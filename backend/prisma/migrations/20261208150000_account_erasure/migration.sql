-- M2.7 stage D (D9, D11, DD-050, DD-057): the erasure workflow. Two ledger columns that hold identifiers only while an
-- erasure is in progress, and one narrow allowance in the audit guard: the erasure of one account may clear that
-- account's identifier and addresses from audit events, and nothing else. No existing row is changed.
-- Rollback: prisma/rollback/20261208150000_account_erasure.down.sql

BEGIN;

ALTER TABLE "DeletionRequest" ADD COLUMN "noticeEmail" TEXT;
ALTER TABLE "DeletionRequest" ADD COLUMN "erasedSubjectId" TEXT;
ALTER TABLE "DeletionRequest" DROP CONSTRAINT "DeletionRequest_completed_is_clean";
ALTER TABLE "DeletionRequest" ADD CONSTRAINT "DeletionRequest_completed_is_clean" CHECK (
  "status" <> 'COMPLETED' OR ("userId" IS NULL AND "requestedById" IS NULL AND "noticeEmail" IS NULL AND "erasedSubjectId" IS NULL
    AND cardinality("storageKeys") = 0 AND "completedAt" IS NOT NULL)
);

CREATE OR REPLACE FUNCTION "femme_audit_event_guard"() RETURNS trigger AS $$
DECLARE
  erased text := NULLIF(current_setting('femme.account_erasure', true), '');
  fixed text[] := ARRAY['actorId', 'subjectId', 'resourceId', 'ipAddress', 'userAgent', 'metadata'];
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

  -- The erasure of one account (DD-057, D11): each column is either unchanged or loses that account and nothing more.
  IF erased IS NOT NULL
     AND (to_jsonb(NEW) - fixed) IS NOT DISTINCT FROM (to_jsonb(OLD) - fixed)
     AND (NEW."actorId" IS NOT DISTINCT FROM OLD."actorId" OR (OLD."actorId" = erased AND NEW."actorId" IS NULL))
     AND (NEW."subjectId" IS NOT DISTINCT FROM OLD."subjectId" OR (OLD."subjectId" = erased AND NEW."subjectId" IS NULL))
     AND (NEW."resourceId" IS NOT DISTINCT FROM OLD."resourceId" OR (OLD."resourceId" = erased AND NEW."resourceId" IS NULL))
     AND (NEW."ipAddress" IS NOT DISTINCT FROM OLD."ipAddress" OR (OLD."actorId" = erased AND NEW."ipAddress" IS NULL))
     AND (NEW."userAgent" IS NOT DISTINCT FROM OLD."userAgent" OR (OLD."actorId" = erased AND NEW."userAgent" IS NULL))
     AND (NEW."metadata" IS NOT DISTINCT FROM OLD."metadata" OR NEW."metadata"::text = replace(OLD."metadata"::text, erased, 'erased')) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

COMMIT;
