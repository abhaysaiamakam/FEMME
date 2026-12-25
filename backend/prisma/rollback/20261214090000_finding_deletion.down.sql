-- Rollback of 20261214090000_finding_deletion. Refused while anyone has deleted findings: without the number, a
-- calculation started before a deletion could publish after it.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FindingDeletionGeneration") THEN
    RAISE EXCEPTION 'Rollback refused: deletion generations exist';
  END IF;
END $$;
DROP TABLE "FindingDeletionGeneration";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214090000_finding_deletion';
COMMIT;
