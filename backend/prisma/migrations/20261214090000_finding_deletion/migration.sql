-- M11.4 stage B2 (Amendment 2, B3): how many times she has deleted findings of each analysis. A calculation started before
-- the latest deletion publishes nothing. Additive: one new table.

BEGIN;

CREATE TABLE "FindingDeletionGeneration" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "analysisKey" VARCHAR(96) NOT NULL,
  "generation" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FindingDeletionGeneration_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FindingDeletionGeneration_positive" CHECK ("generation" >= 1)
);
CREATE UNIQUE INDEX "FindingDeletionGeneration_userId_analysisKey_key" ON "FindingDeletionGeneration"("userId", "analysisKey");
ALTER TABLE "FindingDeletionGeneration" ADD CONSTRAINT "FindingDeletionGeneration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
