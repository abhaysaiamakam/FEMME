/*
  Warnings:

  - A unique constraint covering the columns `[id,userId]` on the table `CycleRecord` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "ReproductiveObservationType" AS ENUM ('BASAL_BODY_TEMPERATURE', 'CERVICAL_MUCUS', 'CERVICAL_OBSERVATION', 'OVULATION_TEST', 'SPOTTING', 'INTERMENSTRUAL_BLEEDING', 'FERTILITY_INDICATOR', 'OTHER');

-- CreateEnum
CREATE TYPE "ReproductiveObservationValueCode" AS ENUM ('DRY', 'STICKY', 'CREAMY', 'WATERY', 'EGG_WHITE', 'LOW', 'MEDIUM', 'HIGH', 'SOFT', 'FIRM', 'OPEN', 'CLOSED', 'POSITIVE', 'NEGATIVE', 'INVALID', 'INCONCLUSIVE', 'LIGHT', 'MODERATE', 'HEAVY', 'PRESENT', 'ABSENT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ReproductiveTemperatureUnit" AS ENUM ('CELSIUS', 'FAHRENHEIT');

-- CreateEnum
CREATE TYPE "ReproductiveMeasurementMethod" AS ENUM ('ORAL', 'VAGINAL', 'RECTAL', 'WEARABLE', 'OTHER');

-- CreateTable
CREATE TABLE "ReproductiveObservation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cycleRecordId" TEXT,
    "type" "ReproductiveObservationType" NOT NULL,
    "observedOn" DATE NOT NULL,
    "observedAt" TIMESTAMP(3),
    "valueCode" "ReproductiveObservationValueCode",
    "numericValue" DECIMAL(8,4),
    "temperatureUnit" "ReproductiveTemperatureUnit",
    "measurementMethod" "ReproductiveMeasurementMethod",
    "details" JSONB,
    "notes" VARCHAR(2000),
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReproductiveObservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReproductiveObservation_userId_observedOn_idx" ON "ReproductiveObservation"("userId", "observedOn");

-- CreateIndex
CREATE INDEX "ReproductiveObservation_userId_type_observedOn_idx" ON "ReproductiveObservation"("userId", "type", "observedOn");

-- CreateIndex
CREATE INDEX "ReproductiveObservation_cycleRecordId_idx" ON "ReproductiveObservation"("cycleRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "CycleRecord_id_userId_key" ON "CycleRecord"("id", "userId");

-- AddForeignKey
ALTER TABLE "ReproductiveObservation" ADD CONSTRAINT "ReproductiveObservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReproductiveObservation" ADD CONSTRAINT "ReproductiveObservation_cycleRecordId_userId_fkey" FOREIGN KEY ("cycleRecordId", "userId") REFERENCES "CycleRecord"("id", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;
