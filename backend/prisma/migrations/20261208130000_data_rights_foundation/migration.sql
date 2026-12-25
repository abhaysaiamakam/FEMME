-- M2.7 stage A (plan §3.2, §6; D10, D14, D15, D21; ADR-070). Additive: five new tables, one account status, two actor
-- and subject columns, one share marker, and break-glass grants that outlive the account they were about. No existing row
-- is changed and nothing exports or deletes anything yet.
-- Rollback: prisma/rollback/20261208130000_data_rights_foundation.down.sql

BEGIN;

ALTER TYPE "AccountStatus" ADD VALUE IF NOT EXISTS 'DEACTIVATED';

CREATE TYPE "ExportScope" AS ENUM ('ALL', 'TIMELINE', 'MEDICATIONS');
CREATE TYPE "ExportStatus" AS ENUM ('REQUESTED', 'RUNNING', 'READY', 'EXPIRED', 'FAILED', 'CANCELLED');
CREATE TYPE "DeletionKind" AS ENUM ('DELETION', 'CLOSURE');
CREATE TYPE "DeletionStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'BLOCKED', 'EXECUTING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- An export she asked for. It goes with her account.
CREATE TABLE "ExportRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "scope" "ExportScope" NOT NULL,
  "status" "ExportStatus" NOT NULL DEFAULT 'REQUESTED',
  "filters" JSONB,
  "artefactKey" TEXT,
  "artefactSha256" CHAR(64),
  "sizeBytes" BIGINT,
  "expiresAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "failureCode" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExportRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExportRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ExportRequest_ready_is_complete" CHECK ("status" <> 'READY' OR ("artefactKey" IS NOT NULL AND "artefactSha256" IS NOT NULL AND "sizeBytes" IS NOT NULL AND "expiresAt" IS NOT NULL)),
  CONSTRAINT "ExportRequest_attempts" CHECK ("attempts" >= 0)
);
CREATE INDEX "ExportRequest_userId_createdAt_idx" ON "ExportRequest"("userId", "createdAt");
CREATE UNIQUE INDEX "ExportRequest_one_active" ON "ExportRequest"("userId") WHERE "status" IN ('REQUESTED', 'RUNNING');

-- The erasure ledger: it survives the account it is about, holding only a hash of its id once finished.
CREATE TABLE "DeletionRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "subjectHash" CHAR(64) NOT NULL,
  "requestedById" TEXT,
  "kind" "DeletionKind" NOT NULL,
  "status" "DeletionStatus" NOT NULL DEFAULT 'REQUESTED',
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "progress" JSONB NOT NULL DEFAULT '{}',
  "storageKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "cancelledAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeletionRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DeletionRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "DeletionRequest_subjectHash_format" CHECK ("subjectHash" ~ '^[0-9a-f]{64}$'),
  -- A finished erasure keeps no identifier and nothing left to delete.
  CONSTRAINT "DeletionRequest_completed_is_clean" CHECK ("status" <> 'COMPLETED' OR ("userId" IS NULL AND "requestedById" IS NULL AND cardinality("storageKeys") = 0 AND "completedAt" IS NOT NULL))
);
CREATE INDEX "DeletionRequest_status_effectiveAt_idx" ON "DeletionRequest"("status", "effectiveAt");
CREATE UNIQUE INDEX "DeletionRequest_one_open" ON "DeletionRequest"("userId") WHERE "status" IN ('REQUESTED', 'SCHEDULED', 'BLOCKED', 'EXECUTING', 'FAILED');

-- A hold placed by staff. While it is not released the database refuses to remove the account.
CREATE TABLE "LegalHold" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "subjectHash" CHAR(64) NOT NULL,
  "placedById" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedById" TEXT,
  "releasedAt" TIMESTAMP(3),
  "releaseReason" TEXT,
  CONSTRAINT "LegalHold_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LegalHold_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "LegalHold_placedById_fkey" FOREIGN KEY ("placedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LegalHold_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LegalHold_subjectHash_format" CHECK ("subjectHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "LegalHold_reason_present" CHECK (char_length(btrim("reason")) >= 10),
  CONSTRAINT "LegalHold_release_complete" CHECK (("releasedAt" IS NULL) = ("releasedById" IS NULL) AND ("releasedAt" IS NULL) = ("releaseReason" IS NULL)),
  CONSTRAINT "LegalHold_active_keeps_account" CHECK ("releasedAt" IS NOT NULL OR "userId" IS NOT NULL)
);
CREATE INDEX "LegalHold_userId_releasedAt_idx" ON "LegalHold"("userId", "releasedAt");

CREATE TABLE "RetentionRun" (
  "id" TEXT NOT NULL,
  "category" VARCHAR(64) NOT NULL,
  "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "purgedCount" INTEGER NOT NULL,
  "succeeded" BOOLEAN NOT NULL,
  "failureCode" VARCHAR(64),
  CONSTRAINT "RetentionRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetentionRun_count" CHECK ("purgedCount" >= 0)
);
CREATE INDEX "RetentionRun_category_ranAt_idx" ON "RetentionRun"("category", "ranAt");

-- DD-056 (D21): the consent evidence that survives an erased account. No account link, name, email or health content.
CREATE TABLE "ConsentEvidence" (
  "id" TEXT NOT NULL,
  "subjectHash" CHAR(64) NOT NULL,
  "type" "ConsentType" NOT NULL,
  "purposeKey" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "policyContentSha256" TEXT,
  "decision" "ConsentStatus" NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retainUntil" TIMESTAMP(3),
  CONSTRAINT "ConsentEvidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsentEvidence_subjectHash_format" CHECK ("subjectHash" ~ '^[0-9a-f]{64}$')
);
CREATE INDEX "ConsentEvidence_subjectHash_idx" ON "ConsentEvidence"("subjectHash");

-- ADR-070: whose data an audit event touched. No foreign key, so that writing an audit never fails because of it
-- (a refused request may name an account that does not exist); erasure clears it (stage D).
ALTER TABLE "AuditEvent" ADD COLUMN "subjectId" TEXT;
CREATE INDEX "AuditEvent_subjectId_occurredAt_idx" ON "AuditEvent"("subjectId", "occurredAt");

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

-- ADR-070: who decided. Null for decisions recorded before this column existed.
ALTER TABLE "HealthConsent" ADD COLUMN "decidedById" TEXT;

CREATE OR REPLACE FUNCTION "femme_health_consent_append_only"() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'expiresAt') IS DISTINCT FROM (to_jsonb(OLD) - 'expiresAt') THEN
    RAISE EXCEPTION 'Consent decisions are append-only; record a new decision instead'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- D15: which shares deactivation suspended, so that reactivation restores only those.
ALTER TABLE "SharePermission" ADD COLUMN "suspendedByDeactivation" BOOLEAN NOT NULL DEFAULT false;

-- D10: break-glass evidence stays when the account it was about is removed, without naming it.
ALTER TABLE "StaffAccessGrant" ALTER COLUMN "subjectUserId" DROP NOT NULL;
ALTER TABLE "StaffAccessGrant" DROP CONSTRAINT "StaffAccessGrant_subjectUserId_fkey";
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "femme_staff_access_grant_guard"() RETURNS trigger AS $$
BEGIN
  -- The removal of the account (a foreign-key action) clears whom the grant was about, and nothing else.
  IF pg_trigger_depth() > 1 AND OLD."subjectUserId" IS NOT NULL AND NEW."subjectUserId" IS NULL
     AND (to_jsonb(NEW) - 'subjectUserId' - 'updatedAt') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'subjectUserId' - 'updatedAt') THEN
    RETURN NEW;
  END IF;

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

COMMIT;
