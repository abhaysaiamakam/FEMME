-- M11.4 stage B (plan §4.1, D2): what each finding counted and left out. Identifiers and codes only, never a value.
-- Written with the finding, never changed, removed only with it. Findings made before this have none.

BEGIN;

CREATE TABLE "FindingEvidenceSet" (
  "id" TEXT NOT NULL,
  "findingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "evaluationDate" DATE NOT NULL,
  "declaredRows" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FindingEvidenceSet_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FindingEvidenceSet_rows" CHECK ("declaredRows" >= 0)
);
CREATE UNIQUE INDEX "FindingEvidenceSet_findingId_key" ON "FindingEvidenceSet"("findingId");
CREATE INDEX "FindingEvidenceSet_userId_idx" ON "FindingEvidenceSet"("userId");

CREATE TABLE "FindingEvidence" (
  "id" TEXT NOT NULL,
  "findingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "recordTable" VARCHAR(64) NOT NULL,
  "recordId" VARCHAR(128) NOT NULL,
  "recordRevision" INTEGER,
  "role" VARCHAR(8) NOT NULL,
  "reason" VARCHAR(64),
  "countKey" VARCHAR(96),
  "unit" INTEGER,
  CONSTRAINT "FindingEvidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FindingEvidence_role" CHECK (
    ("role" = 'COUNTED' AND "reason" IS NULL AND "countKey" IS NOT NULL)
    OR ("role" = 'LEFT_OUT' AND "reason" IS NOT NULL AND "countKey" IS NULL AND "unit" IS NULL))
);
CREATE INDEX "FindingEvidence_findingId_idx" ON "FindingEvidence"("findingId");
CREATE INDEX "FindingEvidence_userId_record_idx" ON "FindingEvidence"("userId", "recordTable", "recordId");

ALTER TABLE "FindingEvidenceSet"
  ADD CONSTRAINT "FindingEvidenceSet_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FindingEvidenceSet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingEvidence"
  ADD CONSTRAINT "FindingEvidence_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FindingEvidence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- As for a finding's inputs: written only while the finding is created, never changed, removed only with it.
CREATE FUNCTION "femme_finding_evidence_guard"() RETURNS trigger AS $$
DECLARE
  parent "Finding"%ROWTYPE;
  declared integer;
  existing integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A finding''s evidence never changes' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "Finding" WHERE "id" = OLD."findingId") THEN
      RAISE EXCEPTION 'A finding''s evidence is removed only with the finding' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  SELECT * INTO parent FROM "Finding" WHERE "id" = NEW."findingId";
  IF NOT FOUND OR parent."userId" <> NEW."userId" THEN
    RAISE EXCEPTION 'Finding evidence belongs to its finding''s owner' USING ERRCODE = 'check_violation';
  END IF;
  IF parent."status" <> 'CURRENT' THEN
    RAISE EXCEPTION 'Evidence is written only while the finding is created' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_TABLE_NAME = 'FindingEvidence' THEN
    SELECT "declaredRows" INTO declared FROM "FindingEvidenceSet" WHERE "findingId" = NEW."findingId";
    SELECT count(*) INTO existing FROM "FindingEvidence" WHERE "findingId" = NEW."findingId";
    IF declared IS NULL OR existing >= declared THEN
      RAISE EXCEPTION 'The finding declared no more evidence rows' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FindingEvidenceSet_guard" BEFORE INSERT OR UPDATE OR DELETE ON "FindingEvidenceSet"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_evidence_guard"();
CREATE TRIGGER "FindingEvidence_guard" BEFORE INSERT OR UPDATE OR DELETE ON "FindingEvidence"
  FOR EACH ROW EXECUTE FUNCTION "femme_finding_evidence_guard"();

COMMIT;
