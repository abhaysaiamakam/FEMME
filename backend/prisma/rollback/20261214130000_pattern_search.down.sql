-- Rollback of 20261214130000_pattern_search. Refused while anyone has the search on, or a finding reads her statement.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PatternSearchSetting") THEN
    RAISE EXCEPTION 'Rollback refused: the pattern search is turned on';
  END IF;
  IF EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" = 'PeriodsStoppedStatement') THEN
    RAISE EXCEPTION 'Rollback refused: findings read a periods-stopped statement';
  END IF;
END $$;
DROP TRIGGER "PeriodsStoppedStatement_finding_stale" ON "PeriodsStoppedStatement";
CREATE OR REPLACE FUNCTION "femme_finding_unrevisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['MedicalDocument','ProfileSectionAssertion']::text[];
$$ LANGUAGE sql IMMUTABLE;
DROP TRIGGER "PeriodsStoppedStatement_provenance_guard" ON "PeriodsStoppedStatement";
ALTER TABLE "PeriodsStoppedStatement" DROP CONSTRAINT "PeriodsStoppedStatement_provenance_valid";
ALTER TABLE "PeriodsStoppedStatement" DROP COLUMN "source", DROP COLUMN "verification", DROP COLUMN "inputChannel";
DROP TABLE "PatternSearchSetting";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214130000_pattern_search';
COMMIT;
