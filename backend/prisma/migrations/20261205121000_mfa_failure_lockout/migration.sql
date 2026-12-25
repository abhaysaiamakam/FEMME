-- M1.2: per-account lockout after repeated wrong second-factor codes (additive).

-- AlterTable
ALTER TABLE "MfaTotpFactor" ADD COLUMN     "failedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

