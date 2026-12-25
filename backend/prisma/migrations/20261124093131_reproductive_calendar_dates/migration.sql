-- AlterTable
ALTER TABLE "CyclePrediction" ALTER COLUMN "predictedDate" SET DATA TYPE DATE;

-- AlterTable
ALTER TABLE "CycleRecord" ALTER COLUMN "periodStart" SET DATA TYPE DATE,
ALTER COLUMN "periodEnd" SET DATA TYPE DATE;
