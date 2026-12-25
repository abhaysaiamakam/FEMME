-- M11.5 stage B2 (plan G8): a reminder she turned on herself. Additive: one new table.

BEGIN;

CREATE TABLE "LoggingReminder" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "relationshipKey" VARCHAR(96) NOT NULL,
  "timeOfDay" VARCHAR(5) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoggingReminder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LoggingReminder_time" CHECK ("timeOfDay" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
CREATE UNIQUE INDEX "LoggingReminder_userId_relationshipKey_key" ON "LoggingReminder"("userId", "relationshipKey");
ALTER TABLE "LoggingReminder" ADD CONSTRAINT "LoggingReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
