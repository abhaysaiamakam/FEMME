-- M1.6 (plan §5, §7): adaptive onboarding. Additive: four new tables of her
-- choices (never health facts); no existing table changes.
BEGIN;

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');
CREATE TYPE "JourneySelectionState" AS ENUM ('INTERESTED', 'ENABLED');
CREATE TYPE "ModuleSelectionState" AS ENUM ('ENABLED', 'DISABLED');
CREATE TYPE "OnboardingStepControlKind" AS ENUM ('SKIPPED', 'PROMPT_DISMISSED', 'PROMPT_POSTPONED');

-- CreateTable
CREATE TABLE "OnboardingState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "catalogueVersion" VARCHAR(16) NOT NULL,
    "promptsStopped" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "JourneySelection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "journeyKey" VARCHAR(48) NOT NULL,
    "state" "JourneySelectionState" NOT NULL,
    "catalogueVersion" VARCHAR(16) NOT NULL,
    "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "JourneySelection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "JourneySelection_key_format" CHECK ("journeyKey" ~ '^[a-z][a-z0-9-]{0,47}$'),
    CONSTRAINT "JourneySelection_withdrawn_after_selected" CHECK ("withdrawnAt" IS NULL OR "withdrawnAt" >= "selectedAt")
);

CREATE TABLE "ModuleSelection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "moduleKey" VARCHAR(48) NOT NULL,
    "state" "ModuleSelectionState" NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModuleSelection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ModuleSelection_key_format" CHECK ("moduleKey" ~ '^[a-z][a-z0-9-]{0,47}$')
);

CREATE TABLE "OnboardingStepControl" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stepKey" VARCHAR(96) NOT NULL,
    "control" "OnboardingStepControlKind" NOT NULL,
    "until" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingStepControl_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OnboardingStepControl_key_format" CHECK ("stepKey" ~ '^[a-z][a-z0-9-]{0,47}\.[a-z][a-z0-9-]{0,47}$'),
    CONSTRAINT "OnboardingStepControl_until_only_when_postponed" CHECK (("control" = 'PROMPT_POSTPONED') = ("until" IS NOT NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingState_userId_key" ON "OnboardingState"("userId");
CREATE INDEX "JourneySelection_userId_withdrawnAt_idx" ON "JourneySelection"("userId", "withdrawnAt");
-- One active selection per journey (plan §5); withdrawn rows are history.
CREATE UNIQUE INDEX "JourneySelection_one_active_per_journey" ON "JourneySelection"("userId", "journeyKey") WHERE "withdrawnAt" IS NULL;
CREATE UNIQUE INDEX "ModuleSelection_userId_moduleKey_key" ON "ModuleSelection"("userId", "moduleKey");
CREATE UNIQUE INDEX "OnboardingStepControl_userId_stepKey_control_key" ON "OnboardingStepControl"("userId", "stepKey", "control");

-- AddForeignKey
ALTER TABLE "OnboardingState" ADD CONSTRAINT "OnboardingState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JourneySelection" ADD CONSTRAINT "JourneySelection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModuleSelection" ADD CONSTRAINT "ModuleSelection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OnboardingStepControl" ADD CONSTRAINT "OnboardingStepControl_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
