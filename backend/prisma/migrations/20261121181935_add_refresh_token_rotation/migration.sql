-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "replacedBySessionId" TEXT,
ADD COLUMN     "rotatedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "AuthSession_familyId_rotatedAt_idx" ON "AuthSession"("familyId", "rotatedAt");
