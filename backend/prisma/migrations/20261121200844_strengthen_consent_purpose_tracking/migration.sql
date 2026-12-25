-- AlterTable
ALTER TABLE "HealthConsent" ADD COLUMN     "purposeKey" TEXT;

-- CreateIndex
CREATE INDEX "HealthConsent_userId_type_purposeKey_createdAt_idx" ON "HealthConsent"("userId", "type", "purposeKey", "createdAt");
