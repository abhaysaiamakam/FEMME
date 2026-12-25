-- M2.4 stage B (HDF-053, plan §3.4): her decisions about possible duplicates. Additive: one new table; no existing row
-- is changed. A log: a decision is never rewritten or removed, only marked undone once. It goes with her account.
-- Only KEEP_BOTH is accepted until stage C adds the record to keep and relaxes the choice rule.
-- Rollback: prisma/rollback/20261208100000_duplicate_decisions.down.sql

BEGIN;

CREATE TYPE "DuplicateRecordType" AS ENUM (
  'PERIOD', 'SYMPTOM', 'MEASUREMENT', 'LABORATORY_RESULT', 'SLEEP', 'ACTIVITY', 'CYCLE_OBSERVATION', 'MEDICATION', 'CONDITION', 'ALLERGY', 'HEALTH_EVENT'
);
CREATE TYPE "DuplicateChoice" AS ENUM ('KEEP_BOTH', 'SAME_THING', 'DISCARD_IMPORT');

CREATE TABLE "DuplicateDecision" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "recordType" "DuplicateRecordType" NOT NULL,
  "firstId" TEXT NOT NULL,
  "secondId" TEXT NOT NULL,
  "choice" "DuplicateChoice" NOT NULL,
  "firstVersion" INTEGER NOT NULL,
  "secondVersion" INTEGER NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt" TIMESTAMP(3),
  "undoneById" TEXT,
  CONSTRAINT "DuplicateDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DuplicateDecision_userId_recordType_decidedAt_idx" ON "DuplicateDecision"("userId", "recordType", "decidedAt");
-- One standing decision per pair as it was when she saw it; a corrected record can be decided again.
CREATE UNIQUE INDEX "DuplicateDecision_one_standing" ON "DuplicateDecision"("userId", "recordType", "firstId", "secondId", "firstVersion", "secondVersion") WHERE "undoneAt" IS NULL;
ALTER TABLE "DuplicateDecision" ADD CONSTRAINT "DuplicateDecision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DuplicateDecision"
  ADD CONSTRAINT "DuplicateDecision_pair_ordered" CHECK ("firstId" COLLATE "C" < "secondId" COLLATE "C"),
  ADD CONSTRAINT "DuplicateDecision_versions" CHECK ("firstVersion" >= 1 AND "secondVersion" >= 1),
  ADD CONSTRAINT "DuplicateDecision_actor" CHECK (char_length("actorId") > 0),
  ADD CONSTRAINT "DuplicateDecision_undo_complete" CHECK (("undoneAt" IS NULL) = ("undoneById" IS NULL)),
  ADD CONSTRAINT "DuplicateDecision_choice_available" CHECK ("choice" = 'KEEP_BOTH');

CREATE FUNCTION "femme_duplicate_decision_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only the removal of her account (a foreign-key action) takes decisions with it.
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Duplicate decisions are never deleted' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."undoneAt" IS NOT NULL OR NEW."undoneAt" IS NULL
     OR (to_jsonb(NEW) - 'undoneAt' - 'undoneById') IS DISTINCT FROM (to_jsonb(OLD) - 'undoneAt' - 'undoneById') THEN
    RAISE EXCEPTION 'A duplicate decision can only be undone, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "DuplicateDecision_guard" BEFORE UPDATE OR DELETE ON "DuplicateDecision" FOR EACH ROW EXECUTE FUNCTION "femme_duplicate_decision_guard"();

COMMIT;
