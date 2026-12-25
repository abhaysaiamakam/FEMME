-- Rollback of M2.6 migration 20261206090000_idempotency_records.
-- Drops only the idempotency table; no health record is touched. Replays of
-- keys claimed before the rollback stop working (the next request with such a
-- key creates a new record), so run only with no client retrying.
BEGIN;
DROP TABLE IF EXISTS "IdempotencyRecord";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206090000_idempotency_records';
COMMIT;
