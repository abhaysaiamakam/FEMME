-- H3 stage C: the feeding log (FeedingEntry). Her own record; a baby is not an account.
CREATE TYPE "FeedingKind" AS ENUM ('BREAST', 'EXPRESSED_MILK', 'FORMULA');
CREATE TYPE "FeedingSide" AS ENUM ('LEFT', 'RIGHT', 'BOTH');
CREATE TYPE "FeedingUnit" AS ENUM ('ML', 'FL_OZ');

CREATE TABLE "FeedingEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT,
  "kind" "FeedingKind" NOT NULL,
  "day" DATE NOT NULL,
  "startTime" VARCHAR(5),
  "side" "FeedingSide",
  "durationMinutes" INTEGER,
  "amount" DECIMAL(6,1),
  "amountUnit" "FeedingUnit",
  "concern" BOOLEAN NOT NULL DEFAULT false,
  "note" VARCHAR(300),
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeedingEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeedingEntry_duration_range" CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 1 AND 240),
  CONSTRAINT "FeedingEntry_amount_range" CHECK ("amount" IS NULL OR ("amount" > 0 AND "amount" <= 2000)),
  CONSTRAINT "FeedingEntry_amount_with_unit" CHECK (("amount" IS NULL) = ("amountUnit" IS NULL)),
  CONSTRAINT "FeedingEntry_kind_fields" CHECK (
    ("kind" = 'BREAST' AND "amount" IS NULL) OR ("kind" <> 'BREAST' AND "amount" IS NOT NULL AND "side" IS NULL)
  )
);
ALTER TABLE "FeedingEntry"
  ADD CONSTRAINT "FeedingEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FeedingEntry_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FeedingEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "FeedingEntry_userId_day_idx" ON "FeedingEntry"("userId", "day");
CREATE INDEX "FeedingEntry_pregnancyId_day_idx" ON "FeedingEntry"("pregnancyId", "day");

-- Whose it is, and in which pregnancy, never changes.
CREATE FUNCTION "femme_feedingentry_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" IS DISTINCT FROM OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A FeedingEntry keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FeedingEntry_fixed" BEFORE UPDATE ON "FeedingEntry" FOR EACH ROW EXECUTE FUNCTION "femme_feedingentry_fixed"();
CREATE TRIGGER "FeedingEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "FeedingEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
