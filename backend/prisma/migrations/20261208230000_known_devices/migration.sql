-- M8.1 stage C (D6, IDN-041): which sign-in signatures she has used lately, as a hash only. Removed after 90 days.
BEGIN;
CREATE TABLE "KnownDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "signatureHash" CHAR(64) NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnownDevice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "KnownDevice_hash_format" CHECK ("signatureHash" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "KnownDevice_userId_signatureHash_key" ON "KnownDevice"("userId", "signatureHash");
CREATE INDEX "KnownDevice_lastSeenAt_idx" ON "KnownDevice"("lastSeenAt");
ALTER TABLE "KnownDevice" ADD CONSTRAINT "KnownDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
