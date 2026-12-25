-- M17.1: the phone signals she switched on and their daily totals.
CREATE TABLE "BehaviourSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "platform" VARCHAR(16) NOT NULL,
  "signals" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BehaviourSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BehaviourSetting_platform_known" CHECK ("platform" IN ('ANDROID', 'IOS'))
);
CREATE UNIQUE INDEX "BehaviourSetting_userId_key" ON "BehaviourSetting"("userId");
ALTER TABLE "BehaviourSetting" ADD CONSTRAINT "BehaviourSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BehaviourDay" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "signal" VARCHAR(32) NOT NULL,
  "category" VARCHAR(24) NOT NULL DEFAULT '',
  "value" INTEGER NOT NULL,
  "platform" VARCHAR(16) NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BehaviourDay_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BehaviourDay_value_not_negative" CHECK ("value" >= 0),
  CONSTRAINT "BehaviourDay_platform_known" CHECK ("platform" IN ('ANDROID', 'IOS'))
);
CREATE UNIQUE INDEX "BehaviourDay_userId_day_signal_category_key" ON "BehaviourDay"("userId", "day", "signal", "category");
ALTER TABLE "BehaviourDay" ADD CONSTRAINT "BehaviourDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
