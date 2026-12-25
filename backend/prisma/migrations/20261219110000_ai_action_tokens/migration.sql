-- M13.6 stage A (frozen plan D4): the confirmation token that lets FEMME AI's action run. Stored hashed (the token is never stored),
-- bound to her, one draft at one revision and its exact content, single use, short-lived. Never shown in an answer, a trace or a log.
BEGIN;

CREATE TABLE "AiActionToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "draftId" TEXT NOT NULL,
  "draftRevision" INTEGER NOT NULL,
  "actionKind" "AiDraftKind" NOT NULL,
  "actionClass" VARCHAR(12) NOT NULL,
  "contentHash" VARCHAR(64) NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiActionToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiActionToken_class" CHECK ("actionClass" IN ('ROUTINE', 'SENSITIVE')),
  CONSTRAINT "AiActionToken_hashes" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$' AND "contentHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "AiActionToken_expiry" CHECK ("expiresAt" > "createdAt")
);

CREATE UNIQUE INDEX "AiActionToken_tokenHash_key" ON "AiActionToken"("tokenHash");
CREATE INDEX "AiActionToken_userId_createdAt_idx" ON "AiActionToken"("userId", "createdAt");
CREATE INDEX "AiActionToken_draftId_idx" ON "AiActionToken"("draftId");
CREATE INDEX "AiActionToken_expiresAt_idx" ON "AiActionToken"("expiresAt");

ALTER TABLE "AiActionToken" ADD CONSTRAINT "AiActionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiActionToken" ADD CONSTRAINT "AiActionToken_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "AiRecordDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
