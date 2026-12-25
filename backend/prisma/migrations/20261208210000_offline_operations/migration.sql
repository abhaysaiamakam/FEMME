-- M2.9 stage A (offline sync, server half): offline operations are remembered for the 30-day offline window (D4, D5).
-- Additive: existing markers are ordinary creates. Rollback: prisma/rollback.
BEGIN;

ALTER TABLE "IdempotencyRecord"
  ADD COLUMN "offline" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "operation" VARCHAR(8) NOT NULL DEFAULT 'CREATE',
  ADD COLUMN "resultRevision" INTEGER;

ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_operation_known" CHECK ("operation" IN ('CREATE', 'UPDATE', 'DELETE'));
-- An offline operation id is hers once, whatever route it was sent to.
CREATE UNIQUE INDEX "IdempotencyRecord_offline_operation" ON "IdempotencyRecord"("userId", "keyHash") WHERE "offline";

COMMIT;
