-- Reverses 20261208120000_baseline_revision_stale: first corrections of old records stop marking findings again (TD-98).
-- Findings already marked stale stay stale: they are calculated again, which is safe.

BEGIN;

CREATE OR REPLACE FUNCTION "femme_finding_stale_on_revision"() RETURNS trigger AS $$
BEGIN
  IF NEW."snapshotKind" = 'PRIOR_STATE' THEN
    PERFORM "femme_finding_mark_stale"(NEW."userId", NEW."recordTable", NEW."recordId");
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208120000_baseline_revision_stale';

COMMIT;
