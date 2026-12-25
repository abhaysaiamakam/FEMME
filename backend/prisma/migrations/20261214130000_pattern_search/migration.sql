-- M11.6 stage C: her opt-in to the pattern search, and her periods-stopped statement as an input that makes a finding
-- out of date when she makes, corrects or withdraws it. No data changes.

BEGIN;

CREATE TABLE "PatternSearchSetting" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatternSearchSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PatternSearchSetting_userId_key" ON "PatternSearchSetting"("userId");
ALTER TABLE "PatternSearchSetting" ADD CONSTRAINT "PatternSearchSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- her statement is a health record of hers, so it says where it came from (ADR-041)
ALTER TABLE "PeriodsStoppedStatement"
  ADD COLUMN "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
  ADD COLUMN "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "inputChannel" "InputChannel" NOT NULL DEFAULT 'FORM';
ALTER TABLE "PeriodsStoppedStatement" ALTER COLUMN "source" DROP DEFAULT, ALTER COLUMN "verification" DROP DEFAULT, ALTER COLUMN "inputChannel" DROP DEFAULT;
ALTER TABLE "PeriodsStoppedStatement" ADD CONSTRAINT "PeriodsStoppedStatement_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "PeriodsStoppedStatement_provenance_guard" BEFORE INSERT OR UPDATE ON "PeriodsStoppedStatement" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

CREATE TRIGGER "PeriodsStoppedStatement_finding_stale" AFTER INSERT OR UPDATE OR DELETE ON "PeriodsStoppedStatement" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();

CREATE OR REPLACE FUNCTION "femme_finding_unrevisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['MedicalDocument','ProfileSectionAssertion','PeriodsStoppedStatement']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
