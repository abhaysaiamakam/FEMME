-- M8.3 stage B (ADR-079): a check-in occurrence can be sent, expire, or be held back, and says why. Additive.

-- AlterEnum
ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'SENT';
ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "CheckInOccurrenceStatus" ADD VALUE IF NOT EXISTS 'SUPPRESSED';

-- AlterTable
ALTER TABLE "CheckInOccurrence" ADD COLUMN "reason" VARCHAR(32);
