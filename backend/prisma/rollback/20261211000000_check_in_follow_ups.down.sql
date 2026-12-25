-- Reverses 20261211000000_check_in_follow_ups. Refused while a document follow-up reminder exists: it would be lost.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LabFollowUpReminder") THEN
    RAISE EXCEPTION 'Rollback refused: document follow-up reminders exist';
  END IF;
END;
$$;

ALTER TABLE "CheckInPreference" DROP CONSTRAINT "CheckInPreference_follow_up_since";
ALTER TABLE "CheckInPreference" DROP COLUMN "labFollowUpSince", DROP COLUMN "lastInactivityPromptAt";
DROP TABLE "LabFollowUpReminder";
DROP TYPE "LabFollowUpStatus";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211000000_check_in_follow_ups';

COMMIT;
