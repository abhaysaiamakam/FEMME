-- Rollback of 20261221120000_feeding_entries (H3 stage C): removes the feeding log and everything it created.
BEGIN;
DROP TABLE "FeedingEntry";
DROP FUNCTION "femme_feedingentry_fixed"();
DROP TYPE "FeedingUnit";
DROP TYPE "FeedingSide";
DROP TYPE "FeedingKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221120000_feeding_entries';
COMMIT;
