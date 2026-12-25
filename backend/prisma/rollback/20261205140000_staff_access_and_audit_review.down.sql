-- Rollback for 20261205140000_staff_access_and_audit_review (M1.4).
-- Refuses when staff evidence exists (any staff account, grant, review or
-- staff-attributed audit event), because removing it would destroy audit
-- evidence. Run with the previous application version, in one transaction.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "StaffAccount")
     OR EXISTS (SELECT 1 FROM "AuditEvent" WHERE "staffActorId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: staff accounts or staff audit evidence exist';
  END IF;
END $$;

DROP TRIGGER "AuditEvent_guard" ON "AuditEvent";
DROP FUNCTION "femme_audit_event_guard"();
DROP TRIGGER "StaffAccessReview_guard" ON "StaffAccessReview";
DROP FUNCTION "femme_staff_access_review_guard"();
DROP TRIGGER "StaffRoleAssignment_guard" ON "StaffRoleAssignment";
DROP FUNCTION "femme_staff_role_assignment_guard"();
DROP TRIGGER "StaffAccessGrant_guard" ON "StaffAccessGrant";
DROP FUNCTION "femme_staff_access_grant_guard"();

ALTER TABLE "AuditEvent" DROP CONSTRAINT "AuditEvent_staffActorId_fkey";
DROP INDEX "AuditEvent_staffActorId_occurredAt_idx";
ALTER TABLE "AuditEvent" DROP COLUMN "staffActorId";

DROP TABLE "StaffAccessReview";
DROP TABLE "StaffAccessGrant";
DROP TABLE "StaffRoleAssignment";
DROP TABLE "StaffSession";
DROP TABLE "StaffInvitation";
DROP TABLE "StaffAccount";

DROP TYPE "StaffAccessReviewOutcome";
DROP TYPE "StaffAccessGrantStatus";
DROP TYPE "StaffAccessGrantKind";
DROP TYPE "StaffAccountStatus";
DROP TYPE "StaffRole";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205140000_staff_access_and_audit_review';

COMMIT;
