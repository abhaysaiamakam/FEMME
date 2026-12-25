-- Reverses 20261208130000_data_rights_foundation. Refused while anything the new tables or columns hold would be lost.
-- PostgreSQL cannot drop an enum value: 'DEACTIVATED' stays in the type (unused).

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ExportRequest") OR EXISTS (SELECT 1 FROM "DeletionRequest") OR EXISTS (SELECT 1 FROM "LegalHold")
     OR EXISTS (SELECT 1 FROM "RetentionRun") OR EXISTS (SELECT 1 FROM "ConsentEvidence") THEN
    RAISE EXCEPTION 'Rollback refused: data-rights records exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "User" WHERE "status"::text = 'DEACTIVATED') THEN
    RAISE EXCEPTION 'Rollback refused: deactivated accounts exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "AuditEvent" WHERE "subjectId" IS NOT NULL) OR EXISTS (SELECT 1 FROM "HealthConsent" WHERE "decidedById" IS NOT NULL) THEN
    IF current_setting('femme.rollback_loses_subjects', true) IS DISTINCT FROM 'yes' THEN
      RAISE EXCEPTION 'Rollback refused: recorded audit subjects or consent deciders would be lost';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM "StaffAccessGrant" WHERE "subjectUserId" IS NULL) THEN
    RAISE EXCEPTION 'Rollback refused: grants about removed accounts exist';
  END IF;
END;
$$;

DROP TABLE "ExportRequest", "DeletionRequest", "LegalHold", "RetentionRun", "ConsentEvidence";
DROP TYPE "ExportScope", "ExportStatus", "DeletionKind", "DeletionStatus";

DROP INDEX "AuditEvent_subjectId_occurredAt_idx";
ALTER TABLE "AuditEvent" DROP COLUMN "subjectId";
ALTER TABLE "HealthConsent" DROP COLUMN "decidedById";
ALTER TABLE "SharePermission" DROP COLUMN "suspendedByDeactivation";

ALTER TABLE "StaffAccessGrant" DROP CONSTRAINT "StaffAccessGrant_subjectUserId_fkey";
ALTER TABLE "StaffAccessGrant" ALTER COLUMN "subjectUserId" SET NOT NULL;
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "femme_audit_event_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('femme.audit_retention_purge', true) = 'on' THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND
     (NEW."id", NEW."staffActorId", NEW."action", NEW."resourceType", NEW."resourceId", NEW."metadata",
      NEW."ipAddress", NEW."userAgent", NEW."occurredAt")
     IS NOT DISTINCT FROM
     (OLD."id", OLD."staffActorId", OLD."action", OLD."resourceType", OLD."resourceId", OLD."metadata",
      OLD."ipAddress", OLD."userAgent", OLD."occurredAt") THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "femme_health_consent_append_only"() RETURNS trigger AS $$
BEGIN
  IF (NEW."userId", NEW."policyId", NEW."type", NEW."status", NEW."purposeKey", NEW."policyVersion",
      NEW."purpose", NEW."grantedAt", NEW."withdrawnAt", NEW."createdAt", NEW."policyContentSha256",
      NEW."legacyBackfill")
     IS DISTINCT FROM
     (OLD."userId", OLD."policyId", OLD."type", OLD."status", OLD."purposeKey", OLD."policyVersion",
      OLD."purpose", OLD."grantedAt", OLD."withdrawnAt", OLD."createdAt", OLD."policyContentSha256",
      OLD."legacyBackfill") THEN
    RAISE EXCEPTION 'Consent decisions are append-only; record a new decision instead'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "femme_staff_access_grant_guard"() RETURNS trigger AS $$
BEGIN
  -- Who, for whom, what, why and for how long never change.
  IF (NEW."kind", NEW."requestedById", NEW."subjectUserId", NEW."scopes", NEW."justification",
      NEW."durationMinutes", NEW."requestedAt", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."kind", OLD."requestedById", OLD."subjectUserId", OLD."scopes", OLD."justification",
      OLD."durationMinutes", OLD."requestedAt", OLD."createdAt") THEN
    RAISE EXCEPTION 'Staff access grant request details are immutable' USING ERRCODE = 'check_violation';
  END IF;

  -- Decision, activation, expiry, revocation and review are written once.
  IF (OLD."approvedById" IS NOT NULL AND NEW."approvedById" IS DISTINCT FROM OLD."approvedById") OR
     (OLD."approvedAt" IS NOT NULL AND NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt") OR
     (OLD."rejectedAt" IS NOT NULL AND NEW."rejectedAt" IS DISTINCT FROM OLD."rejectedAt") OR
     (OLD."activatedAt" IS NOT NULL AND NEW."activatedAt" IS DISTINCT FROM OLD."activatedAt") OR
     (OLD."expiresAt" IS NOT NULL AND NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt") OR
     (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") OR
     (OLD."revokedById" IS NOT NULL AND NEW."revokedById" IS DISTINCT FROM OLD."revokedById") OR
     (OLD."reviewedAt" IS NOT NULL AND (NEW."reviewedAt", NEW."reviewedById", NEW."reviewOutcome", NEW."reviewNotes")
        IS DISTINCT FROM (OLD."reviewedAt", OLD."reviewedById", OLD."reviewOutcome", OLD."reviewNotes")) THEN
    RAISE EXCEPTION 'Staff access grant decisions are written once' USING ERRCODE = 'check_violation';
  END IF;

  -- Allowed status transitions only.
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
      (OLD."status" = 'PENDING_APPROVAL' AND NEW."status" IN ('ACTIVE', 'REJECTED', 'REVOKED')) OR
      (OLD."status" = 'ACTIVE' AND NEW."status" = 'REVOKED')) THEN
    RAISE EXCEPTION 'Invalid staff access grant status transition % -> %', OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;

  -- Usage counters only grow.
  IF NEW."accessCount" < OLD."accessCount" THEN
    RAISE EXCEPTION 'Staff access grant counters cannot decrease' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208130000_data_rights_foundation';

COMMIT;
