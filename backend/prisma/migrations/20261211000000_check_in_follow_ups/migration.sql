-- M8.3 stage D (ADR-079): the opt-in reminder about a document she finished reviewing, and the date of the last inactivity message. Additive.
-- CreateEnum
CREATE TYPE "LabFollowUpStatus" AS ENUM ('PLANNED', 'SENT', 'CANCELLED', 'EXPIRED', 'SUPPRESSED');

-- AlterTable
ALTER TABLE "CheckInPreference" ADD COLUMN     "labFollowUpSince" TIMESTAMP(3),
ADD COLUMN     "lastInactivityPromptAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LabFollowUpReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "LabFollowUpStatus" NOT NULL DEFAULT 'PLANNED',
    "reason" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabFollowUpReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LabFollowUpReminder_documentId_key" ON "LabFollowUpReminder"("documentId");

-- CreateIndex
CREATE INDEX "LabFollowUpReminder_status_dueAt_idx" ON "LabFollowUpReminder"("status", "dueAt");

-- CreateIndex
CREATE INDEX "LabFollowUpReminder_userId_idx" ON "LabFollowUpReminder"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LabFollowUpReminder_documentId_userId_key" ON "LabFollowUpReminder"("documentId", "userId");

-- AddForeignKey
ALTER TABLE "LabFollowUpReminder" ADD CONSTRAINT "LabFollowUpReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabFollowUpReminder" ADD CONSTRAINT "LabFollowUpReminder_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Turned on before this migration: counted from now, so that nothing before it is followed up.
UPDATE "CheckInPreference" SET "labFollowUpSince" = (now() AT TIME ZONE 'UTC') WHERE "labFollowUpEnabled" AND "labFollowUpSince" IS NULL;
ALTER TABLE "CheckInPreference" ADD CONSTRAINT "CheckInPreference_follow_up_since" CHECK ("labFollowUpEnabled" = ("labFollowUpSince" IS NOT NULL));
