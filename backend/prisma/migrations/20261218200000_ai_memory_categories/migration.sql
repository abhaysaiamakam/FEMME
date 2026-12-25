-- M13.1 stage C (frozen plan D4, D8): her AI memory and the kinds of her records FEMME AI may use. Additive: two enums, a new table and
-- three columns on AiSetting. Owner only, never shared, never in the audit trail.

BEGIN;

CREATE TYPE "AiCategory" AS ENUM ('REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'LIFESTYLE', 'PREGNANCY', 'JOURNAL', 'BEHAVIOUR');
CREATE TYPE "AiMemoryKind" AS ENUM ('PREFERENCE', 'CONTEXT');

ALTER TABLE "AiSetting" ADD COLUMN "memoryEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AiSetting" ADD COLUMN "categories" "AiCategory"[] NOT NULL DEFAULT ARRAY[]::"AiCategory"[];
ALTER TABLE "AiSetting" ADD COLUMN "categoriesChosen" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "AiMemoryItem" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" "AiMemoryKind" NOT NULL,
  "text" VARCHAR(300) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiMemoryItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiMemoryItem_text_not_blank" CHECK (length(btrim("text")) > 0)
);
CREATE INDEX "AiMemoryItem_userId_createdAt_idx" ON "AiMemoryItem"("userId", "createdAt");
-- the same thing is not remembered twice
CREATE UNIQUE INDEX "AiMemoryItem_userId_text_key" ON "AiMemoryItem"("userId", lower(btrim("text")));
ALTER TABLE "AiMemoryItem" ADD CONSTRAINT "AiMemoryItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
