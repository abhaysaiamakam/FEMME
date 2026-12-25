-- Reverses 20261209080000_check_in_sending. Occurrence history keeps only planned and cancelled: sent, expired and held
-- ones become cancelled. The new enum values stay in the type (unused), as PostgreSQL cannot drop them.

BEGIN;

UPDATE "CheckInOccurrence" SET "status" = 'CANCELLED' WHERE "status"::text IN ('SENT', 'EXPIRED', 'SUPPRESSED');
ALTER TABLE "CheckInOccurrence" DROP COLUMN "reason";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209080000_check_in_sending';

COMMIT;
