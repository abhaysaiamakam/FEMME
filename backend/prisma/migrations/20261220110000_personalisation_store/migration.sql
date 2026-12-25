-- M14.1 (preference store and transparency, frozen plan 2026-12-20): her experience preferences, their change history, daily counts of how she uses the app, and her pause switch.
-- None of these is a health record. Also the draft placeholder policy for the new PERSONALISATION consent purpose (NOT LEGALLY REVIEWED; it cannot be activated in production).
-- CreateEnum
CREATE TYPE "PreferenceOrigin" AS ENUM ('EXPLICIT', 'INFERRED');

-- CreateEnum
CREATE TYPE "PreferenceStatus" AS ENUM ('ACTIVE', 'SUGGESTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PreferenceChangeKind" AS ENUM ('SET', 'CLEARED', 'SUGGESTED', 'ACCEPTED', 'REJECTED', 'RESET', 'REVERTED');

-- CreateEnum
CREATE TYPE "EngagementKind" AS ENUM ('FEATURE_OPENED', 'QUICK_ACTION_USED', 'INPUT_METHOD_USED', 'REMINDER_ACTED', 'DASHBOARD_REARRANGED');

-- CreateTable
CREATE TABLE "PreferenceEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "value" JSONB NOT NULL,
    "origin" "PreferenceOrigin" NOT NULL,
    "status" "PreferenceStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" VARCHAR(48) NOT NULL,
    "evidenceDays" INTEGER,
    "evidenceShare" DOUBLE PRECISION,
    "registryVersion" VARCHAR(16) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "rejectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreferenceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreferenceChange" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "kind" "PreferenceChangeKind" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "revertedChangeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreferenceChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngagementDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" "EngagementKind" NOT NULL,
    "key" VARCHAR(48) NOT NULL,
    "count" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngagementDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalisationControl" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionPaused" BOOLEAN NOT NULL DEFAULT false,
    "pausedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalisationControl_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PreferenceEntry_userId_key_key" ON "PreferenceEntry"("userId", "key");

-- CreateIndex
CREATE INDEX "PreferenceChange_userId_key_createdAt_idx" ON "PreferenceChange"("userId", "key", "createdAt");

-- CreateIndex
CREATE INDEX "EngagementDay_userId_day_idx" ON "EngagementDay"("userId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "EngagementDay_userId_day_kind_key_key" ON "EngagementDay"("userId", "day", "kind", "key");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalisationControl_userId_key" ON "PersonalisationControl"("userId");

-- AddForeignKey
ALTER TABLE "PreferenceEntry" ADD CONSTRAINT "PreferenceEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferenceChange" ADD CONSTRAINT "PreferenceChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementDay" ADD CONSTRAINT "EngagementDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalisationControl" ADD CONSTRAINT "PersonalisationControl_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules the application also enforces, held by the database as well.
ALTER TABLE "PreferenceEntry" ADD CONSTRAINT "PreferenceEntry_explicit_is_active" CHECK ("origin" <> 'EXPLICIT' OR "status" = 'ACTIVE');
ALTER TABLE "PreferenceEntry" ADD CONSTRAINT "PreferenceEntry_evidence_sane" CHECK (("evidenceDays" IS NULL OR "evidenceDays" >= 0) AND ("evidenceShare" IS NULL OR ("evidenceShare" >= 0 AND "evidenceShare" <= 1)));
ALTER TABLE "EngagementDay" ADD CONSTRAINT "EngagementDay_count_sane" CHECK ("count" >= 1 AND "count" <= 100000);


-- The draft placeholder policy for the PERSONALISATION purpose, in the same shape as the other purposes.
INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "reviewStatus", "createdAt", "updatedAt")
VALUES
  ('cpol_placeholder_personalisation', 'ANALYTICS'::"ConsentType", 'PERSONALISATION', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Adapting FEMME to how you use it', 'Letting FEMME count which features and input methods you use each day, so it can suggest shortcuts. Counts only, never what you wrote. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Adapting FEMME to how you use it.\nLetting FEMME count which features and input methods you use each day, so it can suggest shortcuts. Counts only, never what you wrote or any health information. Never used to decide anything about your health.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops the counting at once and you can ask for the counts to be deleted.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW());
