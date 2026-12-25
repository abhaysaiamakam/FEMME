-- M13.2 stage C (frozen plan D12): what the FEMME AI orchestrator did for each request. Additive: one new table. Holds no question and no
-- text of any record: steps, counts, kinds used and left out, references to records, rule versions, timings. Owner only.

BEGIN;

CREATE TABLE "AiTrace" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conversationId" TEXT,
  "requestId" TEXT NOT NULL,
  "intent" VARCHAR(32) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "totalMs" INTEGER NOT NULL,
  "needs" "AiCategory"[] NOT NULL DEFAULT ARRAY[]::"AiCategory"[],
  "used" "AiCategory"[] NOT NULL DEFAULT ARRAY[]::"AiCategory"[],
  "leftOut" JSONB NOT NULL,
  "steps" JSONB NOT NULL,
  "factRefs" JSONB NOT NULL,
  "findingsDropped" JSONB NOT NULL,
  "layersDropped" JSONB NOT NULL,
  "coverage" JSONB NOT NULL,
  "rules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "AiTrace_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiTrace_totalMs_nonnegative" CHECK ("totalMs" >= 0)
);
CREATE UNIQUE INDEX "AiTrace_requestId_key" ON "AiTrace"("requestId");
CREATE INDEX "AiTrace_userId_createdAt_idx" ON "AiTrace"("userId", "createdAt");
CREATE INDEX "AiTrace_conversationId_idx" ON "AiTrace"("conversationId");
ALTER TABLE "AiTrace" ADD CONSTRAINT "AiTrace_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiTrace" ADD CONSTRAINT "AiTrace_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
