-- M14.3 (personalisation evaluation, frozen plan 2026-12-20): her feedback on a change, what became of each change, and daily aggregates.
CREATE TYPE "AdaptationVerdict" AS ENUM ('HELPFUL', 'NOT_HELPFUL');

CREATE TABLE "AdaptationFeedback" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "changeId" VARCHAR(40) NOT NULL,
  "key" VARCHAR(64) NOT NULL,
  "verdict" "AdaptationVerdict" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdaptationFeedback_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdaptationFeedback_userId_changeId_key" ON "AdaptationFeedback"("userId", "changeId");
CREATE INDEX "AdaptationFeedback_userId_idx" ON "AdaptationFeedback"("userId");
ALTER TABLE "AdaptationFeedback" ADD CONSTRAINT "AdaptationFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AdaptationOutcome" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "changeId" VARCHAR(40) NOT NULL,
  "key" VARCHAR(64) NOT NULL,
  "how" VARCHAR(16) NOT NULL,
  "appliedOn" DATE NOT NULL,
  "useBefore" INTEGER,
  "useAfter" INTEGER,
  "shareBeforePct" INTEGER,
  "shareAfterPct" INTEGER,
  "settledOn" DATE,
  "revertedOn" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdaptationOutcome_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdaptationOutcome_how_known" CHECK ("how" IN ('SET_BY_HER', 'AUTO_APPLIED', 'ACCEPTED', 'REJECTED', 'CLEARED', 'RESET', 'REVERTED', 'SUGGESTED')),
  CONSTRAINT "AdaptationOutcome_counts" CHECK (("useBefore" IS NULL OR "useBefore" >= 0) AND ("useAfter" IS NULL OR "useAfter" >= 0)),
  CONSTRAINT "AdaptationOutcome_share" CHECK (("shareBeforePct" IS NULL OR "shareBeforePct" BETWEEN 0 AND 100) AND ("shareAfterPct" IS NULL OR "shareAfterPct" BETWEEN 0 AND 100))
);
CREATE UNIQUE INDEX "AdaptationOutcome_changeId_key" ON "AdaptationOutcome"("changeId");
CREATE INDEX "AdaptationOutcome_userId_appliedOn_idx" ON "AdaptationOutcome"("userId", "appliedOn");
CREATE INDEX "AdaptationOutcome_appliedOn_idx" ON "AdaptationOutcome"("appliedOn");
ALTER TABLE "AdaptationOutcome" ADD CONSTRAINT "AdaptationOutcome_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PersonalisationMetricDay" (
  "id" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "scope" VARCHAR(64) NOT NULL,
  "metric" VARCHAR(32) NOT NULL,
  "women" INTEGER NOT NULL,
  "value" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PersonalisationMetricDay_pkey" PRIMARY KEY ("id"),
  -- the floor: a value is never kept for a group smaller than five women
  CONSTRAINT "PersonalisationMetricDay_floor" CHECK ("value" IS NULL OR "women" >= 5)
);
CREATE UNIQUE INDEX "PersonalisationMetricDay_day_scope_metric_key" ON "PersonalisationMetricDay"("day", "scope", "metric");
CREATE INDEX "PersonalisationMetricDay_day_idx" ON "PersonalisationMetricDay"("day");
