-- M8.1 stage A: notification records, her delivery settings and per-category pause and snooze (plan §3; NOT-010 to
-- NOT-012). No health content and no free text is stored. Additive. Rollback: prisma/rollback.
BEGIN;

CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('SCHEDULED', 'SENT', 'FAILED', 'SUPPRESSED');

CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "type" VARCHAR(48) NOT NULL,
    "subjectRef" VARCHAR(64) NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "dismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Notification_type_is_a_code" CHECK ("type" ~ '^[a-z][a-z0-9.-]{0,47}$'),
    -- an identifier, never text
    CONSTRAINT "Notification_subject_is_an_id" CHECK ("subjectRef" ~ '^[A-Za-z0-9_:-]{1,64}$'),
    CONSTRAINT "Notification_template_version" CHECK ("templateVersion" >= 1)
);
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");
CREATE UNIQUE INDEX "Notification_id_userId_key" ON "Notification"("id", "userId");
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
CREATE INDEX "Notification_userId_dueAt_idx" ON "Notification"("userId", "dueAt");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'SCHEDULED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "failureCode" VARCHAR(64),

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationDelivery_sent_has_time" CHECK (("status" = 'SENT') = ("sentAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "NotificationDelivery_notificationId_channel_key" ON "NotificationDelivery"("notificationId", "channel");
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery"("status", "nextAttemptAt");
-- same owner as the notification, by the key itself
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_userId_fkey" FOREIGN KEY ("notificationId", "userId") REFERENCES "Notification"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationSettings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "quietEnabled" BOOLEAN NOT NULL DEFAULT true,
    "quietStart" VARCHAR(5) NOT NULL DEFAULT '21:00',
    "quietEnd" VARCHAR(5) NOT NULL DEFAULT '08:00',
    "dailyLimit" INTEGER NOT NULL DEFAULT 5,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationSettings_times" CHECK ("quietStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "quietEnd" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "quietStart" <> "quietEnd"),
    CONSTRAINT "NotificationSettings_limit" CHECK ("dailyLimit" BETWEEN 1 AND 50)
);
CREATE UNIQUE INDEX "NotificationSettings_userId_key" ON "NotificationSettings"("userId");
ALTER TABLE "NotificationSettings" ADD CONSTRAINT "NotificationSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationCategoryControl" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "snoozedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationCategoryControl_pkey" PRIMARY KEY ("id"),
    -- PRO-020: security notices can be neither paused nor snoozed
    CONSTRAINT "NotificationCategoryControl_not_security" CHECK ("category" <> 'SECURITY')
);
CREATE UNIQUE INDEX "NotificationCategoryControl_userId_category_key" ON "NotificationCategoryControl"("userId", "category");
ALTER TABLE "NotificationCategoryControl" ADD CONSTRAINT "NotificationCategoryControl_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
