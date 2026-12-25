-- Rollback of 20261214080000_finding_evidence. Refused while any evidence exists (it would lose the trace of findings).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FindingEvidenceSet") OR EXISTS (SELECT 1 FROM "FindingEvidence") THEN
    RAISE EXCEPTION 'Rollback refused: finding evidence exists';
  END IF;
END $$;
DROP TABLE "FindingEvidence", "FindingEvidenceSet";
DROP FUNCTION "femme_finding_evidence_guard"();
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214080000_finding_evidence';
COMMIT;
