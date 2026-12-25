-- M0.5: additive, nullable correlation ID for outbox events (no backfill needed).
ALTER TABLE "DocumentProcessingOutbox" ADD COLUMN "correlationId" VARCHAR(128);
