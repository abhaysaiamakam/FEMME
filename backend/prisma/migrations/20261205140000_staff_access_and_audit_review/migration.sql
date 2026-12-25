-- M1.4 RBAC, staff access & audit review (ADR-036..ADR-040).
-- Separate staff identities, role assignments, break-glass grants, access
-- reviews, staff provenance on audit events; integrity enforced in the
-- database: separation of duties, grant limits, immutable evidence and an
-- append-only audit log. Additive. Wrapped in a transaction because Prisma
-- Migrate does not make migrations transactional (TD-31).
-- Rollback: prisma/rollback/20261205140000_staff_access_and_audit_review.down.sql

BEGIN;

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('ADMIN', 'SECURITY', 'SUPPORT', 'CLINICAL_REVIEWER', 'MODERATOR', 'VERIFIER');

-- CreateEnum
CREATE TYPE "StaffAccountStatus" AS ENUM ('INVITED', 'ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "StaffAccessGrantKind" AS ENUM ('ORDINARY', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "StaffAccessGrantStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "StaffAccessReviewOutcome" AS ENUM ('APPROPRIATE', 'INAPPROPRIATE', 'NEEDS_FOLLOW_UP');

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "staffActorId" TEXT;

-- CreateTable
CREATE TABLE "StaffAccount" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "passwordHash" TEXT,
    "status" "StaffAccountStatus" NOT NULL DEFAULT 'INVITED',
    "mfaSecretCiphertext" TEXT,
    "mfaEnabledAt" TIMESTAMP(3),
    "mfaLastUsedStep" INTEGER,
    "mfaFailedAttempts" INTEGER NOT NULL DEFAULT 0,
    "mfaLockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "invitedById" TEXT,
    "disabledAt" TIMESTAMP(3),
    "disabledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffInvitation" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "enrolmentTokenHash" TEXT,
    "enrolmentExpiresAt" TIMESTAMP(3),
    "enrolmentCompletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffSession" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffRoleAssignment" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "grantedById" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokeReason" TEXT,

    CONSTRAINT "StaffRoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAccessGrant" (
    "id" TEXT NOT NULL,
    "kind" "StaffAccessGrantKind" NOT NULL,
    "status" "StaffAccessGrantStatus" NOT NULL,
    "requestedById" TEXT NOT NULL,
    "subjectUserId" TEXT NOT NULL,
    "scopes" TEXT[],
    "justification" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "activatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "accessCount" INTEGER NOT NULL DEFAULT 0,
    "lastAccessAt" TIMESTAMP(3),
    "suspicionFlags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewOutcome" "StaffAccessReviewOutcome",
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAccessReview" (
    "id" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotSha256" TEXT NOT NULL,
    "findings" JSONB NOT NULL,
    "notes" TEXT,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffAccessReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffAccount_email_key" ON "StaffAccount"("email");

-- CreateIndex
CREATE INDEX "StaffAccount_status_idx" ON "StaffAccount"("status");

-- CreateIndex
CREATE UNIQUE INDEX "StaffInvitation_tokenHash_key" ON "StaffInvitation"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "StaffInvitation_enrolmentTokenHash_key" ON "StaffInvitation"("enrolmentTokenHash");

-- CreateIndex
CREATE INDEX "StaffInvitation_staffId_idx" ON "StaffInvitation"("staffId");

-- CreateIndex
CREATE INDEX "StaffSession_staffId_expiresAt_idx" ON "StaffSession"("staffId", "expiresAt");

-- CreateIndex
CREATE INDEX "StaffRoleAssignment_staffId_revokedAt_idx" ON "StaffRoleAssignment"("staffId", "revokedAt");

-- CreateIndex
CREATE INDEX "StaffRoleAssignment_role_revokedAt_idx" ON "StaffRoleAssignment"("role", "revokedAt");

-- CreateIndex
CREATE INDEX "StaffAccessGrant_subjectUserId_status_idx" ON "StaffAccessGrant"("subjectUserId", "status");

-- CreateIndex
CREATE INDEX "StaffAccessGrant_requestedById_requestedAt_idx" ON "StaffAccessGrant"("requestedById", "requestedAt");

-- CreateIndex
CREATE INDEX "StaffAccessGrant_status_expiresAt_idx" ON "StaffAccessGrant"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "StaffAccessGrant_reviewedAt_idx" ON "StaffAccessGrant"("reviewedAt");

-- CreateIndex
CREATE INDEX "StaffAccessReview_completedAt_idx" ON "StaffAccessReview"("completedAt");

-- CreateIndex
CREATE INDEX "AuditEvent_staffActorId_occurredAt_idx" ON "AuditEvent"("staffActorId", "occurredAt");

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_staffActorId_fkey" FOREIGN KEY ("staffActorId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccount" ADD CONSTRAINT "StaffAccount_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffInvitation" ADD CONSTRAINT "StaffInvitation_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffSession" ADD CONSTRAINT "StaffSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRoleAssignment" ADD CONSTRAINT "StaffRoleAssignment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRoleAssignment" ADD CONSTRAINT "StaffRoleAssignment_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRoleAssignment" ADD CONSTRAINT "StaffRoleAssignment_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessGrant" ADD CONSTRAINT "StaffAccessGrant_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAccessReview" ADD CONSTRAINT "StaffAccessReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ------------------------------------------------------------------
-- Break-glass grants: limits and separation of duties (ADR-038)
-- ------------------------------------------------------------------
ALTER TABLE "StaffAccessGrant"
  ADD CONSTRAINT "StaffAccessGrant_duration_limit"
    CHECK ("durationMinutes" BETWEEN 1 AND 60 AND ("kind" <> 'EMERGENCY' OR "durationMinutes" <= 30)),
  ADD CONSTRAINT "StaffAccessGrant_justification_length"
    CHECK (char_length(btrim("justification")) BETWEEN 30 AND 2000),
  ADD CONSTRAINT "StaffAccessGrant_scopes_present"
    CHECK (cardinality("scopes") >= 1),
  ADD CONSTRAINT "StaffAccessGrant_active_window"
    CHECK ("status" <> 'ACTIVE' OR (
      "activatedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND
      "expiresAt" <= "activatedAt" + make_interval(mins => "durationMinutes"))),
  ADD CONSTRAINT "StaffAccessGrant_ordinary_needs_approval"
    CHECK ("kind" <> 'ORDINARY' OR "activatedAt" IS NULL OR "approvedById" IS NOT NULL),
  ADD CONSTRAINT "StaffAccessGrant_emergency_not_approved"
    CHECK ("kind" <> 'EMERGENCY' OR "approvedById" IS NULL),
  ADD CONSTRAINT "StaffAccessGrant_no_self_approval"
    CHECK ("approvedById" IS NULL OR "approvedById" <> "requestedById"),
  ADD CONSTRAINT "StaffAccessGrant_independent_review"
    CHECK ("reviewedById" IS NULL OR (
      "reviewedById" <> "requestedById" AND "reviewedById" IS DISTINCT FROM "approvedById")),
  ADD CONSTRAINT "StaffAccessGrant_review_complete"
    CHECK (("reviewedAt" IS NULL) = ("reviewedById" IS NULL) AND ("reviewedAt" IS NULL) = ("reviewOutcome" IS NULL));

CREATE FUNCTION "femme_staff_access_grant_guard"() RETURNS trigger AS $$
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

CREATE TRIGGER "StaffAccessGrant_guard"
  BEFORE UPDATE ON "StaffAccessGrant"
  FOR EACH ROW EXECUTE FUNCTION "femme_staff_access_grant_guard"();

-- ------------------------------------------------------------------
-- Role assignments: revocation is the only change, once (ADR-037)
-- ------------------------------------------------------------------
ALTER TABLE "StaffRoleAssignment"
  ADD CONSTRAINT "StaffRoleAssignment_no_self_grant"
    CHECK ("grantedById" IS NULL OR "grantedById" <> "staffId"),
  ADD CONSTRAINT "StaffRoleAssignment_reason_present"
    CHECK (char_length(btrim("reason")) >= 10),
  ADD CONSTRAINT "StaffRoleAssignment_revoke_complete"
    CHECK (("revokedAt" IS NULL) = ("revokeReason" IS NULL));

CREATE FUNCTION "femme_staff_role_assignment_guard"() RETURNS trigger AS $$
BEGIN
  IF (NEW."staffId", NEW."role", NEW."grantedById", NEW."grantedAt", NEW."reason")
     IS DISTINCT FROM (OLD."staffId", OLD."role", OLD."grantedById", OLD."grantedAt", OLD."reason")
     OR OLD."revokedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Staff role assignments are immutable; revoke and grant again' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "StaffRoleAssignment_guard"
  BEFORE UPDATE ON "StaffRoleAssignment"
  FOR EACH ROW EXECUTE FUNCTION "femme_staff_role_assignment_guard"();

-- ------------------------------------------------------------------
-- Access-review evidence is append-only
-- ------------------------------------------------------------------
CREATE FUNCTION "femme_staff_access_review_guard"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Staff access reviews are append-only evidence' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "StaffAccessReview_guard"
  BEFORE UPDATE OR DELETE ON "StaffAccessReview"
  FOR EACH ROW EXECUTE FUNCTION "femme_staff_access_review_guard"();

-- ------------------------------------------------------------------
-- Audit log integrity (ADR-039)
-- ------------------------------------------------------------------
-- No update except the user-deletion action (actorId -> NULL, ON DELETE
-- SET NULL); no delete except under the retention-purge session setting
-- reserved for the M2.7 retention job (DD-056, R-29).
CREATE FUNCTION "femme_audit_event_guard"() RETURNS trigger AS $$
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

CREATE TRIGGER "AuditEvent_guard"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "femme_audit_event_guard"();

COMMIT;
