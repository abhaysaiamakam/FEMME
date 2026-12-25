-- M5.5 stage C (ADR-080; DOC-008, DOC-062): a history of each document, kept from now on, and counts of how often values
-- read from documents were confirmed, corrected or rejected. Additive. Existing documents get the events their own rows
-- still date, marked reconstructed (and approximate where the row kept no exact time); nothing is guessed beyond that.

BEGIN;

-- CreateEnum
CREATE TYPE "DocumentEventKind" AS ENUM ('UPLOADED', 'PROCESSING_REQUESTED', 'READ', 'READ_FAILED', 'VALUE_CONFIRMED', 'VALUE_CORRECTED', 'VALUE_REJECTED', 'REVIEW_FINISHED', 'TYPE_CHANGED', 'TYPE_SUGGESTION_ACCEPTED', 'TYPE_SUGGESTION_DISMISSED', 'DATE_ACCEPTED', 'TAG_ADDED', 'TAG_REMOVED', 'INTERACTION_LINKED', 'INTERACTION_UNLINKED', 'ARCHIVED', 'FOLLOW_UP_SENT');

-- CreateTable
CREATE TABLE "DocumentEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "kind" "DocumentEventKind" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "reconstructed" BOOLEAN NOT NULL DEFAULT false,
    "approximate" BOOLEAN NOT NULL DEFAULT false,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractionCorrectionCount" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "processingVersion" VARCHAR(80) NOT NULL,
    "confirmed" INTEGER NOT NULL DEFAULT 0,
    "corrected" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractionCorrectionCount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentEvent_documentId_occurredAt_idx" ON "DocumentEvent"("documentId", "occurredAt");

-- CreateIndex
CREATE INDEX "DocumentEvent_userId_idx" ON "DocumentEvent"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionCorrectionCount_day_processingVersion_key" ON "ExtractionCorrectionCount"("day", "processingVersion");

-- AddForeignKey
ALTER TABLE "DocumentEvent" ADD CONSTRAINT "DocumentEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentEvent" ADD CONSTRAINT "DocumentEvent_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Append-only: an event is never changed, and is removed only with its document (a cascade, so one trigger deep).
CREATE FUNCTION "femme_document_event_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Document events are never changed' USING ERRCODE = 'check_violation';
  END IF;
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Document events are removed only with their document' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DocumentEvent_append_only" BEFORE UPDATE OR DELETE ON "DocumentEvent"
  FOR EACH ROW EXECUTE FUNCTION "femme_document_event_append_only"();

ALTER TABLE "ExtractionCorrectionCount" ADD CONSTRAINT "ExtractionCorrectionCount_counts" CHECK ("confirmed" >= 0 AND "corrected" >= 0 AND "rejected" >= 0);

-- Reconstruction for documents that already exist.
INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'UPLOADED', d."uploadedAt", true, false FROM "MedicalDocument" d;

INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'PROCESSING_REQUESTED', e."createdAt", true, false
    FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId";

-- read: when its first value was saved; a reading with no values left no time but its last change
INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'READ',
         COALESCE((SELECT min(o."createdAt") FROM "DocumentObservation" o WHERE o."extractionId" = e."id"), e."updatedAt"), true,
         NOT EXISTS (SELECT 1 FROM "DocumentObservation" o WHERE o."extractionId" = e."id")
    FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId"
   WHERE e."status" IN ('NEEDS_REVIEW', 'COMPLETED');

INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'READ_FAILED', e."updatedAt", true, true
    FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId"
   WHERE e."status" = 'FAILED';

INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate", "detail")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id",
         (CASE r."action" WHEN 'CONFIRMED' THEN 'VALUE_CONFIRMED' WHEN 'CORRECTED' THEN 'VALUE_CORRECTED' ELSE 'VALUE_REJECTED' END)::"DocumentEventKind",
         r."createdAt", true, false, jsonb_build_object('observationId', o."id")
    FROM "DocumentObservationReview" r
    JOIN "DocumentObservation" o ON o."id" = r."observationId"
    JOIN "DocumentExtraction" e ON e."id" = o."extractionId"
    JOIN "MedicalDocument" d ON d."id" = e."documentId";

INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'REVIEW_FINISHED', e."reviewedAt", true, false
    FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId"
   WHERE e."reviewedAt" IS NOT NULL;

INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate", "detail")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), l."userId", l."documentId", 'TAG_ADDED', l."createdAt", true, false, jsonb_build_object('tagKind', t."kind"::text)
    FROM "DocumentTagLink" l JOIN "DocumentTag" t ON t."id" = l."tagId";

-- archived: the row keeps no time for it, only its last change
INSERT INTO "DocumentEvent" ("id", "userId", "documentId", "kind", "occurredAt", "reconstructed", "approximate")
  SELECT 'dev_' || replace(gen_random_uuid()::text, '-', ''), d."userId", d."id", 'ARCHIVED', d."updatedAt", true, true
    FROM "MedicalDocument" d WHERE d."status" = 'ARCHIVED';

-- Counts from the reviews already made, by the day of each review and the version that read the value.
INSERT INTO "ExtractionCorrectionCount" ("id", "day", "processingVersion", "confirmed", "corrected", "rejected", "updatedAt")
  SELECT 'ecc_' || replace(gen_random_uuid()::text, '-', ''), (r."createdAt" AT TIME ZONE 'UTC')::date, COALESCE(e."processingVersion", 'unknown'),
         count(*) FILTER (WHERE r."action" = 'CONFIRMED'), count(*) FILTER (WHERE r."action" = 'CORRECTED'), count(*) FILTER (WHERE r."action" = 'REJECTED'), now()
    FROM "DocumentObservationReview" r
    JOIN "DocumentObservation" o ON o."id" = r."observationId"
    JOIN "DocumentExtraction" e ON e."id" = o."extractionId"
   GROUP BY 2, 3;

COMMIT;
