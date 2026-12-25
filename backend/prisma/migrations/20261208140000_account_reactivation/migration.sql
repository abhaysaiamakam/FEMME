-- M2.7 stage C (D15, IDN-103): the single-use link that reactivates an account she deactivated. Additive: one table.
-- Rollback: prisma/rollback/20261208140000_account_reactivation.down.sql

BEGIN;

CREATE TABLE "AccountReactivationToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountReactivationToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccountReactivationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccountReactivationToken_attempts" CHECK ("attempts" >= 0)
);
CREATE UNIQUE INDEX "AccountReactivationToken_tokenHash_key" ON "AccountReactivationToken"("tokenHash");
CREATE INDEX "AccountReactivationToken_userId_expiresAt_idx" ON "AccountReactivationToken"("userId", "expiresAt");

COMMIT;
