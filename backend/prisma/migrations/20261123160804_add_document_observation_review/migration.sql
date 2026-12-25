/*
  Warnings:

  - A unique constraint covering the columns `[sourceObservationId]` on the table `LaboratoryResult` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "DocumentObservationStatus" AS ENUM ('PENDING_REVIEW', 'USER_CONFIRMED', 'USER_CORRECTED', 'CLINICIAN_CONFIRMED', 'CLINICIAN_CORRECTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DocumentObservationReviewAction" AS ENUM ('CONFIRMED', 'CORRECTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DocumentObservationReviewerRole" AS ENUM ('PATIENT', 'CLINICIAN');

-- AlterTable
ALTER TABLE "LaboratoryResult" ADD COLUMN     "sourceObservationId" TEXT;

-- CreateTable
CREATE TABLE "DocumentObservation" (
    "id" TEXT NOT NULL,
    "extractionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "originalTestName" VARCHAR(255) NOT NULL,
    "originalValue" VARCHAR(255) NOT NULL,
    "originalUnit" VARCHAR(100),
    "originalReferenceRange" VARCHAR(255),
    "originalReportedFlag" VARCHAR(32),
    "originalEvidence" TEXT NOT NULL,
    "sourcePage" INTEGER NOT NULL,
    "reviewStatus" "DocumentObservationStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewedTestName" VARCHAR(255),
    "reviewedValue" VARCHAR(255),
    "reviewedUnit" VARCHAR(100),
    "reviewedReferenceRange" VARCHAR(255),
    "reviewedReportedFlag" VARCHAR(32),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentObservationReview" (
    "id" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "actorId" TEXT,
    "reviewerRole" "DocumentObservationReviewerRole" NOT NULL,
    "action" "DocumentObservationReviewAction" NOT NULL,
    "reviewedTestName" VARCHAR(255),
    "reviewedValue" VARCHAR(255),
    "reviewedUnit" VARCHAR(100),
    "reviewedReferenceRange" VARCHAR(255),
    "reviewedReportedFlag" VARCHAR(32),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentObservationReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentObservation_extractionId_reviewStatus_idx" ON "DocumentObservation"("extractionId", "reviewStatus");

-- CreateIndex
CREATE INDEX "DocumentObservation_reviewedById_reviewedAt_idx" ON "DocumentObservation"("reviewedById", "reviewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentObservation_extractionId_position_key" ON "DocumentObservation"("extractionId", "position");

-- CreateIndex
CREATE INDEX "DocumentObservationReview_observationId_createdAt_idx" ON "DocumentObservationReview"("observationId", "createdAt");

-- CreateIndex
CREATE INDEX "DocumentObservationReview_actorId_createdAt_idx" ON "DocumentObservationReview"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LaboratoryResult_sourceObservationId_key" ON "LaboratoryResult"("sourceObservationId");

-- Backfill existing observations from extractions awaiting review.
-- Original DocumentExtraction.extractedData remains unchanged.
-- Deterministic IDs and the unique extraction/position constraint
-- make this backfill safe to retry.

WITH extracted_observations AS (
    SELECT
        extraction."id" AS "extractionId",
        (item.ordinality - 1)::INTEGER AS "position",
        item.value AS "observation",
        CASE
            WHEN
                jsonb_typeof(item.value -> 'sourcePage') = 'number'
                AND (item.value ->> 'sourcePage') ~ '^[0-9]{1,3}$'
            THEN (item.value ->> 'sourcePage')::INTEGER
            ELSE NULL
        END AS "sourcePage"
    FROM "DocumentExtraction" AS extraction
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(
                extraction."extractedData" -> 'laboratoryResults'
            ) = 'array'
            THEN extraction."extractedData" -> 'laboratoryResults'
            ELSE '[]'::jsonb
        END
    ) WITH ORDINALITY AS item(value, ordinality)
    WHERE extraction."status" = 'NEEDS_REVIEW'::"ExtractionStatus"
)
INSERT INTO "DocumentObservation" (
    "id",
    "extractionId",
    "position",
    "originalTestName",
    "originalValue",
    "originalUnit",
    "originalReferenceRange",
    "originalReportedFlag",
    "originalEvidence",
    "sourcePage",
    "reviewStatus",
    "createdAt",
    "updatedAt"
)
SELECT
    'obs_backfill_' || md5(
        extracted."extractionId" || ':' || extracted."position"::TEXT
    ),
    extracted."extractionId",
    extracted."position",
    extracted."observation" ->> 'testName',
    extracted."observation" ->> 'originalValue',
    NULLIF(extracted."observation" ->> 'unit', ''),
    NULLIF(extracted."observation" ->> 'referenceRange', ''),
    NULLIF(extracted."observation" ->> 'reportedFlag', ''),
    extracted."observation" ->> 'evidence',
    extracted."sourcePage",
    'PENDING_REVIEW'::"DocumentObservationStatus",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM extracted_observations AS extracted
WHERE
    jsonb_typeof(extracted."observation") = 'object'
    AND jsonb_typeof(extracted."observation" -> 'testName') = 'string'
    AND jsonb_typeof(extracted."observation" -> 'originalValue') = 'string'
    AND jsonb_typeof(extracted."observation" -> 'evidence') = 'string'
    AND extracted."sourcePage" BETWEEN 1 AND 100
ON CONFLICT ("extractionId", "position") DO NOTHING;

-- AddForeignKey
ALTER TABLE "DocumentObservation" ADD CONSTRAINT "DocumentObservation_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "DocumentExtraction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentObservation" ADD CONSTRAINT "DocumentObservation_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentObservationReview" ADD CONSTRAINT "DocumentObservationReview_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "DocumentObservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentObservationReview" ADD CONSTRAINT "DocumentObservationReview_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_sourceObservationId_fkey" FOREIGN KEY ("sourceObservationId") REFERENCES "DocumentObservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
