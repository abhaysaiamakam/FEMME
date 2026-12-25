-- M11.6 amendment 1: her own statement that her periods have stopped. Additive: one new table.

BEGIN;

CREATE TABLE "PeriodsStoppedStatement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "lastPeriodOn" DATE NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PeriodsStoppedStatement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PeriodsStoppedStatement_from_1900" CHECK ("lastPeriodOn" >= DATE '1900-01-01')
);
CREATE UNIQUE INDEX "PeriodsStoppedStatement_userId_key" ON "PeriodsStoppedStatement"("userId");
ALTER TABLE "PeriodsStoppedStatement" ADD CONSTRAINT "PeriodsStoppedStatement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
