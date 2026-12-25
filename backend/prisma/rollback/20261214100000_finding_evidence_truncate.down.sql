-- Rollback of 20261214100000_finding_evidence_truncate. Refused while any evidence exists: it would take away its protection.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FindingEvidenceSet") OR EXISTS (SELECT 1 FROM "FindingEvidence") THEN
    RAISE EXCEPTION 'Rollback refused: finding evidence exists';
  END IF;
END $$;
DROP TRIGGER "FindingEvidenceSet_no_truncate" ON "FindingEvidenceSet";
DROP TRIGGER "FindingEvidence_no_truncate" ON "FindingEvidence";
DROP FUNCTION "femme_finding_evidence_no_truncate"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214100000_finding_evidence_truncate';
COMMIT;
