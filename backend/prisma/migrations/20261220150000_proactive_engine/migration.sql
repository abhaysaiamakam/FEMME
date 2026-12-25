-- M14.4 stage A (proactive intelligence engine, frozen plan 2026-12-20): what FEMME noticed and offers to look at, what she did with each kind,
-- the engine's decisions as reason codes, and its runs. Holds no health value.
CREATE TYPE "ProactiveStatus" AS ENUM ('NEW', 'SEEN', 'OPENED', 'DISMISSED', 'SNOOZED', 'WITHDRAWN', 'EXPIRED');

CREATE TABLE "ProactiveObservation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" VARCHAR(32) NOT NULL,
  "subjectKey" VARCHAR(120) NOT NULL,
  "threadKey" VARCHAR(120) NOT NULL,
  "supportClass" VARCHAR(24) NOT NULL,
  "support" JSONB NOT NULL,
  "whyCode" VARCHAR(48) NOT NULL,
  "reasonCodes" TEXT[],
  "templateKey" VARCHAR(48) NOT NULL,
  "templateVersion" INTEGER NOT NULL DEFAULT 1,
  "params" JSONB NOT NULL,
  "language" VARCHAR(8) NOT NULL,
  "policyVersion" VARCHAR(24) NOT NULL,
  "dedupeKey" VARCHAR(160) NOT NULL,
  "delivery" VARCHAR(12) NOT NULL DEFAULT 'IN_APP',
  "sensitive" BOOLEAN NOT NULL DEFAULT false,
  "notificationId" TEXT,
  "status" "ProactiveStatus" NOT NULL DEFAULT 'NEW',
  "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "shownAt" TIMESTAMP(3),
  "openedAt" TIMESTAMP(3),
  "dismissedAt" TIMESTAMP(3),
  "snoozedUntil" TIMESTAMP(3),
  "withdrawnAt" TIMESTAMP(3),
  "withdrawnReason" VARCHAR(32),
  "dismissReason" VARCHAR(24),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProactiveObservation_pkey" PRIMARY KEY ("id"),
  -- PRO-043, PRO-046: no observation without something it rests on (a non-empty list of references)
  CONSTRAINT "ProactiveObservation_has_support" CHECK (jsonb_typeof("support") = 'array' AND jsonb_array_length("support") >= 1),
  CONSTRAINT "ProactiveObservation_support_class" CHECK ("supportClass" IN ('FINDING_RESULT', 'OPEN_RECORD', 'CONFIRMED_RECORD', 'PREDICTION_ESTIMATE', 'USER_REQUEST')),
  CONSTRAINT "ProactiveObservation_delivery_known" CHECK ("delivery" IN ('IN_APP', 'NOTIFY', 'DIGEST')),
  -- the state and its time stamps agree
  CONSTRAINT "ProactiveObservation_withdrawn_agrees" CHECK (("status" = 'WITHDRAWN') = ("withdrawnAt" IS NOT NULL)),
  CONSTRAINT "ProactiveObservation_dismissed_agrees" CHECK (("status" = 'DISMISSED') = ("dismissedAt" IS NOT NULL)),
  CONSTRAINT "ProactiveObservation_snoozed_agrees" CHECK (("status" = 'SNOOZED') = ("snoozedUntil" IS NOT NULL)),
  CONSTRAINT "ProactiveObservation_window" CHECK ("validUntil" > "validFrom"),
  -- a sensitive kind is never pushed by default: a sensitive item can be NOTIFY only when it was allowed; the engine sets that, the table only keeps it known
  CONSTRAINT "ProactiveObservation_version_positive" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "ProactiveObservation_userId_dedupeKey_key" ON "ProactiveObservation"("userId", "dedupeKey");
CREATE INDEX "ProactiveObservation_userId_status_validUntil_idx" ON "ProactiveObservation"("userId", "status", "validUntil");
CREATE INDEX "ProactiveObservation_userId_threadKey_createdAt_idx" ON "ProactiveObservation"("userId", "threadKey", "createdAt");
CREATE INDEX "ProactiveObservation_validUntil_idx" ON "ProactiveObservation"("validUntil");
ALTER TABLE "ProactiveObservation" ADD CONSTRAINT "ProactiveObservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProactiveKindStat" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" VARCHAR(32) NOT NULL,
  "shown" INTEGER NOT NULL DEFAULT 0,
  "opened" INTEGER NOT NULL DEFAULT 0,
  "acted" INTEGER NOT NULL DEFAULT 0,
  "dismissed" INTEGER NOT NULL DEFAULT 0,
  "snoozed" INTEGER NOT NULL DEFAULT 0,
  "withdrawn" INTEGER NOT NULL DEFAULT 0,
  "dismissStreak" INTEGER NOT NULL DEFAULT 0,
  "pausedUntil" TIMESTAMP(3),
  "lastShownAt" TIMESTAMP(3),
  "openHours" INTEGER[] DEFAULT ARRAY[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]::INTEGER[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProactiveKindStat_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProactiveKindStat_counts" CHECK ("shown" >= 0 AND "opened" >= 0 AND "acted" >= 0 AND "dismissed" >= 0 AND "snoozed" >= 0 AND "withdrawn" >= 0 AND "dismissStreak" >= 0),
  CONSTRAINT "ProactiveKindStat_hours" CHECK (array_length("openHours", 1) = 24)
);
CREATE UNIQUE INDEX "ProactiveKindStat_userId_kind_key" ON "ProactiveKindStat"("userId", "kind");
ALTER TABLE "ProactiveKindStat" ADD CONSTRAINT "ProactiveKindStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProactiveDecision" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "kind" VARCHAR(32) NOT NULL,
  "outcome" VARCHAR(12) NOT NULL,
  "reasons" TEXT[],
  "policyVersion" VARCHAR(24) NOT NULL,
  "observationId" TEXT,
  "runId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProactiveDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProactiveDecision_outcome_known" CHECK ("outcome" IN ('CREATED', 'HELD', 'SUPPRESSED', 'WITHDRAWN'))
);
CREATE INDEX "ProactiveDecision_userId_day_idx" ON "ProactiveDecision"("userId", "day");
CREATE INDEX "ProactiveDecision_day_idx" ON "ProactiveDecision"("day");
ALTER TABLE "ProactiveDecision" ADD CONSTRAINT "ProactiveDecision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProactiveRun" (
  "id" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "policyVersion" VARCHAR(24) NOT NULL,
  "women" INTEGER NOT NULL DEFAULT 0,
  "created" INTEGER NOT NULL DEFAULT 0,
  "held" INTEGER NOT NULL DEFAULT 0,
  "suppressed" INTEGER NOT NULL DEFAULT 0,
  "withdrawn" INTEGER NOT NULL DEFAULT 0,
  "failed" INTEGER NOT NULL DEFAULT 0,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "status" VARCHAR(10) NOT NULL DEFAULT 'OK',
  CONSTRAINT "ProactiveRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProactiveRun_status_known" CHECK ("status" IN ('OK', 'PARTIAL', 'ABORTED'))
);
CREATE INDEX "ProactiveRun_startedAt_idx" ON "ProactiveRun"("startedAt");
