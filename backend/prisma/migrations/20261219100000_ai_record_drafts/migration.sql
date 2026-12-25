-- M13.5 stage A (frozen plan D6): what FEMME AI prepared from her own words, for her to confirm. NOT a health record: it is on no
-- timeline, share, analysis or AI context. Nothing becomes a record until she confirms it. Expires after 24 hours.
BEGIN;

CREATE TYPE "AiDraftKind" AS ENUM ('SYMPTOM', 'PERIOD', 'BLEEDING_DAY', 'MEDICINE_DOSE', 'SLEEP', 'CHECK_IN', 'DRINK', 'WEIGHT', 'SYMPTOM_UPDATE', 'PERIOD_END', 'FOOD', 'ACTIVITY', 'BLOOD_PRESSURE', 'BODY_MEASUREMENT', 'FERTILITY_OBSERVATION', 'JOURNAL', 'PMDD_DAY', 'ATTEMPT_DAY', 'PREGNANCY_TEST', 'TRYING_START', 'TRYING_END', 'PREGNANCY_MILESTONE', 'PREGNANCY_BODY_CHANGE', 'PREGNANCY_DATING', 'HEALTH_EVENT', 'HEALTH_GOAL', 'CONDITION', 'ALLERGY', 'FAMILY_HISTORY', 'MEDICINE', 'MEDICATION_REACTION', 'CONTRACEPTION', 'LIFE_STAGE', 'CORRECTION', 'NO_HORMONAL_MEDICINES', 'PERIODS_STOPPED', 'SECTION_NONE', 'ALLERGY_ASSESSMENT', 'PREGNANCY_ENTRY', 'EPISODE_MARK', 'MIGRAINE_MEDICINE', 'PAIN_MEDICINE', 'LIFESTYLE_PROFILE', 'REPRODUCTIVE_HISTORY', 'MEDICATION_SCHEDULE', 'CHECK_IN_CREATE', 'CHECK_INS_PAUSE_ALL', 'MEDICATION_REMINDER', 'QUIET_HOURS', 'UNIT_PREFERENCE');
CREATE TYPE "AiDraftStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISCARDED', 'EXPIRED');

CREATE TABLE "AiRecordDraft" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "sourceMessageId" TEXT NOT NULL,
  "kind" "AiDraftKind" NOT NULL,
  "fields" JSONB NOT NULL,
  "quotes" JSONB NOT NULL,
  "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "targetTable" VARCHAR(40),
  "targetId" TEXT,
  "targetRevision" INTEGER,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "AiDraftStatus" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "confirmedTable" VARCHAR(40),
  "confirmedId" TEXT,
  "confirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiRecordDraft_pkey" PRIMARY KEY ("id"),
  -- the shape of what is stored: objects, never a value of another kind
  CONSTRAINT "AiRecordDraft_fields_object" CHECK (jsonb_typeof("fields") = 'object' AND jsonb_typeof("quotes") = 'object'),
  -- a draft that became a record says which, and only a confirmed draft does
  CONSTRAINT "AiRecordDraft_confirmed_consistent" CHECK (
    ("status" = 'CONFIRMED' AND "confirmedTable" IS NOT NULL AND "confirmedId" IS NOT NULL AND "confirmedAt" IS NOT NULL)
    OR ("status" <> 'CONFIRMED' AND "confirmedTable" IS NULL AND "confirmedId" IS NULL AND "confirmedAt" IS NULL)
  ),
  -- an update names the kind of record it changes, and the record and the revision she saw once it is known (it is not known while she is
  -- asked which of two it is, and it must be known before it is confirmed); nothing else names a target
  CONSTRAINT "AiRecordDraft_target_consistent" CHECK (
    ("kind" IN ('SYMPTOM_UPDATE', 'PERIOD_END', 'TRYING_END', 'CORRECTION', 'ALLERGY_ASSESSMENT') AND "targetTable" IS NOT NULL AND (("targetId" IS NULL) = ("targetRevision" IS NULL)) AND ("status" <> 'CONFIRMED' OR "targetId" IS NOT NULL))
    OR ("kind" NOT IN ('SYMPTOM_UPDATE', 'PERIOD_END', 'TRYING_END', 'CORRECTION', 'ALLERGY_ASSESSMENT') AND "targetTable" IS NULL AND "targetId" IS NULL AND "targetRevision" IS NULL)
  ),
  CONSTRAINT "AiRecordDraft_revision_positive" CHECK ("revision" >= 1)
);
-- one message can hold several things (a bad night and a headache): one draft of each kind, at most three (the service limits it)
CREATE UNIQUE INDEX "AiRecordDraft_sourceMessageId_kind_key" ON "AiRecordDraft"("sourceMessageId", "kind");
CREATE INDEX "AiRecordDraft_sourceMessageId_idx" ON "AiRecordDraft"("sourceMessageId");
CREATE INDEX "AiRecordDraft_userId_status_createdAt_idx" ON "AiRecordDraft"("userId", "status", "createdAt");
CREATE INDEX "AiRecordDraft_expiresAt_idx" ON "AiRecordDraft"("expiresAt");
ALTER TABLE "AiRecordDraft" ADD CONSTRAINT "AiRecordDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiRecordDraft" ADD CONSTRAINT "AiRecordDraft_conversationId_userId_fkey" FOREIGN KEY ("conversationId", "userId") REFERENCES "AiConversation"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiRecordDraft" ADD CONSTRAINT "AiRecordDraft_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId") REFERENCES "AiMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- the reply that shows a draft links to it (an id, no foreign key: the message is kept when a draft is purged)
ALTER TABLE "AiMessage" ADD COLUMN "draftId" VARCHAR(40);
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_draft_assistant_only" CHECK ("draftId" IS NULL OR "role" = 'ASSISTANT');

COMMIT;
