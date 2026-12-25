-- M13.4 stage A (frozen plan D4, D5): what the assistant adds to a conversation. Additive: nullable columns only. A message gets a client id
-- (so a retried question is answered once), the id of the message it answers, the trace of the request that made it and its source
-- (the model's checked answer or her own records). The trace gets the tokens of the records an answer cited. **No text**: ids, codes and tokens.

BEGIN;

ALTER TABLE "AiMessage"
  ADD COLUMN "clientMessageId" VARCHAR(64),
  ADD COLUMN "replyToId" TEXT,
  ADD COLUMN "traceId" TEXT,
  ADD COLUMN "answerSource" VARCHAR(12);

ALTER TABLE "AiMessage"
  ADD CONSTRAINT "AiMessage_answerSource_known" CHECK ("answerSource" IS NULL OR "answerSource" IN ('MODEL', 'FALLBACK', 'FIXED')),
  ADD CONSTRAINT "AiMessage_assistant_fields" CHECK (("role" = 'ASSISTANT') OR ("replyToId" IS NULL AND "traceId" IS NULL AND "answerSource" IS NULL));

CREATE UNIQUE INDEX "AiMessage_conversationId_clientMessageId_key" ON "AiMessage"("conversationId", "clientMessageId") WHERE "clientMessageId" IS NOT NULL;
CREATE UNIQUE INDEX "AiMessage_replyToId_key" ON "AiMessage"("replyToId") WHERE "replyToId" IS NOT NULL;

ALTER TABLE "AiTrace" ADD COLUMN "cited" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMIT;
