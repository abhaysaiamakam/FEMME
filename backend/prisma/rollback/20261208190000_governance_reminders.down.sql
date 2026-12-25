-- Rollback of 20261208190000_governance_reminders. Refuses once a governance review is recorded; reminder rows are not
-- governance evidence and go with the table.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "GovernanceReview") THEN
    RAISE EXCEPTION 'Rollback refused: governance review records exist (M3.2 plan)';
  END IF;
END $$;
DROP TABLE "GovernanceReview";
DROP TABLE "GovernanceDigest";
DROP FUNCTION "femme_governance_review_append_only"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208190000_governance_reminders';
COMMIT;
