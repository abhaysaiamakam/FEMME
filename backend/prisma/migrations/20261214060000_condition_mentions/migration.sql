-- M5.7 stage B (plan §4): conditions named in her documents. Additive: two tables, one type and one nullable column.
-- A mention goes with its document; her "no" for a condition does not.

BEGIN;

CREATE TYPE "ConditionMentionAnswer" AS ENUM ('ADDED', 'REFUSED');

CREATE TABLE "DocumentConditionMention" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "extractionId" TEXT NOT NULL,
  "conditionCode" VARCHAR(64) NOT NULL,
  "sentence" VARCHAR(240) NOT NULL,
  "sourcePage" INTEGER NOT NULL,
  "rulesVersion" VARCHAR(64) NOT NULL,
  "answer" "ConditionMentionAnswer",
  "answeredAt" TIMESTAMP(3),
  "conditionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentConditionMention_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentConditionMention_page" CHECK ("sourcePage" >= 1),
  CONSTRAINT "DocumentConditionMention_answered" CHECK (("answer" IS NULL) = ("answeredAt" IS NULL))
);
CREATE UNIQUE INDEX "DocumentConditionMention_documentId_conditionCode_key" ON "DocumentConditionMention"("documentId", "conditionCode");
CREATE INDEX "DocumentConditionMention_userId_answer_idx" ON "DocumentConditionMention"("userId", "answer");
ALTER TABLE "DocumentConditionMention"
  ADD CONSTRAINT "DocumentConditionMention_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentConditionMention_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "DocumentConditionMention_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ConditionPromptRefusal" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conditionCode" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConditionPromptRefusal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConditionPromptRefusal_userId_conditionCode_key" ON "ConditionPromptRefusal"("userId", "conditionCode");
ALTER TABLE "ConditionPromptRefusal" ADD CONSTRAINT "ConditionPromptRefusal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MedicalCondition" ADD COLUMN "sourceDocumentId" TEXT;
CREATE INDEX "MedicalCondition_sourceDocumentId_idx" ON "MedicalCondition"("sourceDocumentId");
ALTER TABLE "MedicalCondition" ADD CONSTRAINT "MedicalCondition_sourceDocumentId_userId_fkey"
  FOREIGN KEY ("sourceDocumentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE SET NULL ("sourceDocumentId") ON UPDATE CASCADE;

COMMIT;
