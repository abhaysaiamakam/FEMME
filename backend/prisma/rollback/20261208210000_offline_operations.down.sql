-- Rollback of M2.9 migration 20261208210000_offline_operations. Refuses while an offline operation is still remembered:
-- forgetting it could let a replay create a second record.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "IdempotencyRecord" WHERE "offline" AND "expiresAt" > now()) THEN
    RAISE EXCEPTION 'Rollback refused: offline operations are still within their window (M2.9)';
  END IF;
END $$;
DELETE FROM "IdempotencyRecord" WHERE "offline";
DROP INDEX "IdempotencyRecord_offline_operation";
ALTER TABLE "IdempotencyRecord" DROP CONSTRAINT "IdempotencyRecord_operation_known";
ALTER TABLE "IdempotencyRecord" DROP COLUMN "offline", DROP COLUMN "operation", DROP COLUMN "resultRevision";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208210000_offline_operations';
COMMIT;
