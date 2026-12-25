-- M13.1 stage D (frozen plan D9, DAT-026): a pointer to each request sent to an AI provider that keeps what it receives, so that its deletion
-- can be asked for when her conversation or account is removed. Additive: one new table. Holds no content. Written only for such a provider.

BEGIN;

CREATE TABLE "AiVendorRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conversationId" TEXT,
  "requestId" TEXT NOT NULL,
  "provider" VARCHAR(32) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiVendorRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiVendorRequest_requestId_key" ON "AiVendorRequest"("requestId");
CREATE INDEX "AiVendorRequest_userId_idx" ON "AiVendorRequest"("userId");
CREATE INDEX "AiVendorRequest_conversationId_idx" ON "AiVendorRequest"("conversationId");
ALTER TABLE "AiVendorRequest" ADD CONSTRAINT "AiVendorRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiVendorRequest" ADD CONSTRAINT "AiVendorRequest_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
