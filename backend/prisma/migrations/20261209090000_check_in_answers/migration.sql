-- M8.3 stage C (ADR-079): her responses to a check-in: answered, skipped, put off, and the record an answer made. Additive.
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'ANSWERED';
ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'SKIPPED';
ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'DEFERRED';

-- AlterTable
ALTER TABLE "CheckInOccurrence" ADD COLUMN     "answeredAt" TIMESTAMP(3),
ADD COLUMN     "deferCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "deferUntil" TIMESTAMP(3),
ADD COLUMN     "wellbeingCheckInId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CheckInOccurrence_wellbeingCheckInId_key" ON "CheckInOccurrence"("wellbeingCheckInId");

-- AddForeignKey
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_wellbeingCheckInId_fkey" FOREIGN KEY ("wellbeingCheckInId") REFERENCES "WellbeingCheckIn"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- compared as text: a value added to an enum cannot be used in the same migration
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_defer_count" CHECK ("deferCount" BETWEEN 0 AND 2);
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_deferred" CHECK ("status"::text <> 'DEFERRED' OR "deferUntil" IS NOT NULL);
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_answered" CHECK ("status"::text <> 'ANSWERED' OR "answeredAt" IS NOT NULL);
-- only an answer makes a record
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_record" CHECK ("wellbeingCheckInId" IS NULL OR "status"::text = 'ANSWERED');
