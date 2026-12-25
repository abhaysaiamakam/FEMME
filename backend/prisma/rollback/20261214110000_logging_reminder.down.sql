-- Rollback of 20261214110000_logging_reminder. Refused while anyone has a reminder turned on: it was her choice.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LoggingReminder") THEN
    RAISE EXCEPTION 'Rollback refused: logging reminders exist';
  END IF;
END $$;
DROP TABLE "LoggingReminder";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214110000_logging_reminder';
COMMIT;
