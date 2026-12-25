-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'ACCESS_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'ACCESS_DENIED';

-- AlterTable
ALTER TABLE "SharePermission" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "purposeDescription" TEXT,
ADD COLUMN     "purposeKey" TEXT;

-- CreateIndex
CREATE INDEX "SharePermission_ownerId_purposeKey_status_idx" ON "SharePermission"("ownerId", "purposeKey", "status");

-- CreateIndex
CREATE INDEX "SharePermission_recipientId_purposeKey_status_idx" ON "SharePermission"("recipientId", "purposeKey", "status");

-- CreateIndex
CREATE INDEX "SharePermission_expiresAt_status_idx" ON "SharePermission"("expiresAt", "status");
