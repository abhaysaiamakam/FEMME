-- M13.4 stage E (frozen plan D14): what a woman says about one of FEMME AI's answers. A code and nothing else: no free text. One per answer.
-- Owner only; it goes with the answer when the answer or the account goes.
BEGIN;

CREATE TYPE "AiFeedbackRating" AS ENUM ('HELPFUL', 'NOT_HELPFUL', 'UNSAFE', 'WRONG_RECORD', 'OTHER');

CREATE TABLE "AiMessageFeedback" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "rating" "AiFeedbackRating" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiMessageFeedback_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiMessageFeedback_messageId_key" ON "AiMessageFeedback"("messageId");
CREATE INDEX "AiMessageFeedback_userId_idx" ON "AiMessageFeedback"("userId");
CREATE INDEX "AiMessageFeedback_rating_createdAt_idx" ON "AiMessageFeedback"("rating", "createdAt");
ALTER TABLE "AiMessageFeedback" ADD CONSTRAINT "AiMessageFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiMessageFeedback" ADD CONSTRAINT "AiMessageFeedback_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "AiMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
