-- CreateEnum
CREATE TYPE "ConsentPolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- AlterTable
ALTER TABLE "HealthConsent" ADD COLUMN     "policyId" TEXT;

-- CreateTable
CREATE TABLE "ConsentPolicy" (
    "id" TEXT NOT NULL,
    "type" "ConsentType" NOT NULL,
    "purposeKey" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "policyText" TEXT NOT NULL,
    "status" "ConsentPolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsentPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsentPolicy_type_purposeKey_status_idx" ON "ConsentPolicy"("type", "purposeKey", "status");

-- CreateIndex
CREATE INDEX "ConsentPolicy_status_effectiveAt_idx" ON "ConsentPolicy"("status", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentPolicy_type_purposeKey_version_key" ON "ConsentPolicy"("type", "purposeKey", "version");

-- CreateIndex
CREATE INDEX "HealthConsent_userId_policyId_createdAt_idx" ON "HealthConsent"("userId", "policyId", "createdAt");

-- AddForeignKey
ALTER TABLE "HealthConsent" ADD CONSTRAINT "HealthConsent_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "ConsentPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
