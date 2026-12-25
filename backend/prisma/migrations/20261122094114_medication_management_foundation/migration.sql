-- CreateEnum
CREATE TYPE "MedicationFrequencyType" AS ENUM ('ONCE', 'DAILY', 'WEEKLY', 'SELECTED_DAYS', 'EVERY_N_DAYS', 'AS_NEEDED');

-- CreateEnum
CREATE TYPE "MedicationDoseStatus" AS ENUM ('TAKEN', 'SKIPPED', 'MISSED');

-- AlterTable
ALTER TABLE "Medication" ADD COLUMN     "activeIngredient" TEXT,
ADD COLUMN     "brandName" TEXT,
ADD COLUMN     "formulation" TEXT,
ADD COLUMN     "prescribedAt" TIMESTAMP(3),
ADD COLUMN     "prescriptionDocumentId" TEXT,
ADD COLUMN     "strength" TEXT;

-- CreateTable
CREATE TABLE "MedicationSchedule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "frequencyType" "MedicationFrequencyType" NOT NULL,
    "timesOfDay" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "intervalDays" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "instructions" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationDoseLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "scheduleId" TEXT,
    "status" "MedicationDoseStatus" NOT NULL,
    "scheduledFor" TIMESTAMP(3),
    "takenAt" TIMESTAMP(3),
    "notes" TEXT,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationDoseLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicationReaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "symptomEntryId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "severity" "SymptomSeverity",
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicationReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MedicationSchedule_userId_isActive_startsAt_idx" ON "MedicationSchedule"("userId", "isActive", "startsAt");

-- CreateIndex
CREATE INDEX "MedicationSchedule_medicationId_isActive_idx" ON "MedicationSchedule"("medicationId", "isActive");

-- CreateIndex
CREATE INDEX "MedicationDoseLog_userId_recordedAt_idx" ON "MedicationDoseLog"("userId", "recordedAt");

-- CreateIndex
CREATE INDEX "MedicationDoseLog_medicationId_scheduledFor_idx" ON "MedicationDoseLog"("medicationId", "scheduledFor");

-- CreateIndex
CREATE INDEX "MedicationDoseLog_status_recordedAt_idx" ON "MedicationDoseLog"("status", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationDoseLog_scheduleId_scheduledFor_key" ON "MedicationDoseLog"("scheduleId", "scheduledFor");

-- CreateIndex
CREATE INDEX "MedicationReaction_userId_startedAt_idx" ON "MedicationReaction"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "MedicationReaction_medicationId_startedAt_idx" ON "MedicationReaction"("medicationId", "startedAt");

-- CreateIndex
CREATE INDEX "MedicationReaction_symptomEntryId_idx" ON "MedicationReaction"("symptomEntryId");

-- CreateIndex
CREATE INDEX "Medication_prescriptionDocumentId_idx" ON "Medication"("prescriptionDocumentId");

-- AddForeignKey
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_prescriptionDocumentId_fkey" FOREIGN KEY ("prescriptionDocumentId") REFERENCES "MedicalDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationSchedule" ADD CONSTRAINT "MedicationSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationSchedule" ADD CONSTRAINT "MedicationSchedule_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseLog" ADD CONSTRAINT "MedicationDoseLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseLog" ADD CONSTRAINT "MedicationDoseLog_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationDoseLog" ADD CONSTRAINT "MedicationDoseLog_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "MedicationSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReaction" ADD CONSTRAINT "MedicationReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReaction" ADD CONSTRAINT "MedicationReaction_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationReaction" ADD CONSTRAINT "MedicationReaction_symptomEntryId_fkey" FOREIGN KEY ("symptomEntryId") REFERENCES "SymptomEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
