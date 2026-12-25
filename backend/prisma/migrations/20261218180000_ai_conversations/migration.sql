-- M13.1 stage B (frozen plan §4, D3): her AI choices and her conversations with FEMME AI. Additive: three new tables and two enums.
-- Owner only, never shared, never in the audit trail. Messages are append only.

BEGIN;

CREATE TYPE "AiRetention" AS ENUM ('SESSION_ONLY', 'DAYS_30', 'DAYS_90', 'UNTIL_DELETED');
CREATE TYPE "AiMessageRole" AS ENUM ('USER', 'ASSISTANT');

CREATE TABLE "AiSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "retention" "AiRetention" NOT NULL DEFAULT 'DAYS_30',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiSetting_userId_key" ON "AiSetting"("userId");
ALTER TABLE "AiSetting" ADD CONSTRAINT "AiSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AiConversation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" VARCHAR(120),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiConversation_title_not_blank" CHECK ("title" IS NULL OR length(btrim("title")) > 0)
);
CREATE UNIQUE INDEX "AiConversation_id_userId_key" ON "AiConversation"("id", "userId");
CREATE INDEX "AiConversation_userId_lastMessageAt_idx" ON "AiConversation"("userId", "lastMessageAt");
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AiMessage" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "role" "AiMessageRole" NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiMessage_content_size" CHECK (length(btrim("content")) > 0 AND length("content") <= 8000)
);
CREATE INDEX "AiMessage_conversationId_createdAt_idx" ON "AiMessage"("conversationId", "createdAt");
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversationId_userId_fkey" FOREIGN KEY ("conversationId", "userId") REFERENCES "AiConversation"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- a message is never edited: it is removed with its conversation or not at all
CREATE FUNCTION "AiMessage_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'An AI message is never edited' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER "AiMessage_append_only" BEFORE UPDATE ON "AiMessage" FOR EACH ROW EXECUTE FUNCTION "AiMessage_append_only"();

COMMIT;
