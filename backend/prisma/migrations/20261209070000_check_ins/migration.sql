-- M8.3 stage A (ADR-079): her check-in and tracking-reminder schedules, the occurrences planned from them, and her follow-up choices. Additive.

-- CreateEnum
CREATE TYPE "CheckInKind" AS ENUM ('CYCLE', 'WELLBEING', 'CONDITION', 'TRACKING');

-- CreateEnum
CREATE TYPE "TrackingKind" AS ENUM ('BASAL_TEMPERATURE', 'OVULATION_TEST', 'SYMPTOMS', 'MOOD', 'SLEEP', 'HYDRATION');

-- CreateEnum
CREATE TYPE "CheckInFrequency" AS ENUM ('DAILY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "CheckInOccurrenceStatus" AS ENUM ('PLANNED', 'CANCELLED');

-- CreateTable
CREATE TABLE "CheckInSchedule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "CheckInKind" NOT NULL,
    "trackingKind" "TrackingKind",
    "conditionId" TEXT,
    "frequency" "CheckInFrequency" NOT NULL,
    "daysOfWeek" INTEGER[],
    "timeOfDay" VARCHAR(5) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckInSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckInOccurrence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" "CheckInOccurrenceStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckInOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckInPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "inactivityPrompts" BOOLEAN NOT NULL DEFAULT true,
    "labFollowUpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "labFollowUpDays" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckInPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckInSchedule_userId_enabled_idx" ON "CheckInSchedule"("userId", "enabled");

-- CreateIndex
CREATE INDEX "CheckInSchedule_enabled_id_idx" ON "CheckInSchedule"("enabled", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CheckInSchedule_id_userId_key" ON "CheckInSchedule"("id", "userId");

-- CreateIndex
CREATE INDEX "CheckInOccurrence_status_scheduledFor_idx" ON "CheckInOccurrence"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "CheckInOccurrence_userId_scheduledFor_idx" ON "CheckInOccurrence"("userId", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "CheckInOccurrence_scheduleId_scheduledFor_key" ON "CheckInOccurrence"("scheduleId", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "CheckInPreference_userId_key" ON "CheckInPreference"("userId");

-- AddForeignKey
ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckInOccurrence" ADD CONSTRAINT "CheckInOccurrence_scheduleId_userId_fkey" FOREIGN KEY ("scheduleId", "userId") REFERENCES "CheckInSchedule"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckInPreference" ADD CONSTRAINT "CheckInPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_time" CHECK ("timeOfDay" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_days" CHECK (
  ("frequency" = 'DAILY' AND cardinality("daysOfWeek") = 0)
  OR ("frequency" = 'WEEKLY' AND cardinality("daysOfWeek") BETWEEN 1 AND 7 AND "daysOfWeek" <@ ARRAY[1,2,3,4,5,6,7])
);
-- a tracking reminder says what it is for; the other kinds do not; only a condition check-in names a condition
ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_kind" CHECK (
  (("kind" = 'TRACKING') = ("trackingKind" IS NOT NULL))
  AND ("kind" = 'CONDITION' OR "conditionId" IS NULL)
);
ALTER TABLE "CheckInSchedule" ADD CONSTRAINT "CheckInSchedule_dates" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn");
ALTER TABLE "CheckInPreference" ADD CONSTRAINT "CheckInPreference_days" CHECK ("labFollowUpDays" BETWEEN 1 AND 14);

-- A condition check-in is about one of her own conditions, whoever writes the row.
CREATE FUNCTION "femme_check_in_condition_is_hers"() RETURNS trigger AS $$
BEGIN
  IF NEW."conditionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "MedicalCondition" WHERE "id" = NEW."conditionId" AND "userId" = NEW."userId"
  ) THEN
    RAISE EXCEPTION 'A check-in can only be about one of her own conditions';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CheckInSchedule_condition_is_hers"
  BEFORE INSERT OR UPDATE OF "conditionId", "userId" ON "CheckInSchedule"
  FOR EACH ROW EXECUTE FUNCTION "femme_check_in_condition_is_hers"();

-- A change that alters when or whether a check-in happens cancels what is still to come, at once. The planner then
-- plans again from what holds. This writes occurrences only, never a schedule (D5).
CREATE FUNCTION "femme_cancel_check_ins_of_schedule"() RETURNS trigger AS $$
BEGIN
  UPDATE "CheckInOccurrence" SET "status" = 'CANCELLED', "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "scheduleId" = NEW."id" AND "status" = 'PLANNED' AND "scheduledFor" >= (now() AT TIME ZONE 'UTC');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CheckInSchedule_cancel_check_ins"
  AFTER UPDATE ON "CheckInSchedule"
  FOR EACH ROW
  WHEN (
    OLD."enabled" IS DISTINCT FROM NEW."enabled" OR OLD."frequency" IS DISTINCT FROM NEW."frequency"
    OR OLD."daysOfWeek" IS DISTINCT FROM NEW."daysOfWeek" OR OLD."timeOfDay" IS DISTINCT FROM NEW."timeOfDay"
    OR OLD."timezone" IS DISTINCT FROM NEW."timezone" OR OLD."startsOn" IS DISTINCT FROM NEW."startsOn"
    OR OLD."endsOn" IS DISTINCT FROM NEW."endsOn" OR OLD."kind" IS DISTINCT FROM NEW."kind"
    OR OLD."conditionId" IS DISTINCT FROM NEW."conditionId"
  )
  EXECUTE FUNCTION "femme_cancel_check_ins_of_schedule"();
