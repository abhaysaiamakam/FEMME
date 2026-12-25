-- CreateEnum
CREATE TYPE "DocumentOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "DocumentProcessingOutbox" (
    "id" TEXT NOT NULL,
    "extractionId" TEXT NOT NULL,
    "status" "DocumentOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockToken" TEXT,
    "publishedAt" TIMESTAMP(3),
    "lastError" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentProcessingOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentProcessingOutbox_extractionId_key" ON "DocumentProcessingOutbox"("extractionId");

-- CreateIndex
CREATE INDEX "DocumentProcessingOutbox_status_availableAt_createdAt_idx" ON "DocumentProcessingOutbox"("status", "availableAt", "createdAt");

-- CreateIndex
CREATE INDEX "DocumentProcessingOutbox_status_lockedAt_idx" ON "DocumentProcessingOutbox"("status", "lockedAt");

-- AddForeignKey
ALTER TABLE "DocumentProcessingOutbox" ADD CONSTRAINT "DocumentProcessingOutbox_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "DocumentExtraction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
