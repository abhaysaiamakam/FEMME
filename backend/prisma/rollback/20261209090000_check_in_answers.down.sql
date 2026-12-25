-- Reverses 20261209090000_check_in_answers. Occurrence history keeps only what Stage B knew: answered, skipped and put-off
-- ones become cancelled. A wellbeing record an answer made is NOT deleted; only the link to it goes. The new enum values
-- stay in the type (unused), as PostgreSQL cannot drop them.

BEGIN;

UPDATE "CheckInOccurrence" SET "status" = 'CANCELLED', "reason" = NULL WHERE "status"::text IN ('ANSWERED', 'SKIPPED', 'DEFERRED');
ALTER TABLE "CheckInOccurrence" DROP CONSTRAINT "CheckInOccurrence_record";
ALTER TABLE "CheckInOccurrence" DROP CONSTRAINT "CheckInOccurrence_answered";
ALTER TABLE "CheckInOccurrence" DROP CONSTRAINT "CheckInOccurrence_deferred";
ALTER TABLE "CheckInOccurrence" DROP CONSTRAINT "CheckInOccurrence_defer_count";
ALTER TABLE "CheckInOccurrence" DROP CONSTRAINT "CheckInOccurrence_wellbeingCheckInId_fkey";
DROP INDEX "CheckInOccurrence_wellbeingCheckInId_key";
ALTER TABLE "CheckInOccurrence" DROP COLUMN "answeredAt", DROP COLUMN "deferCount", DROP COLUMN "deferUntil", DROP COLUMN "wellbeingCheckInId";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209090000_check_in_answers';

COMMIT;
