-- M11.4 stage E (Amendment 1, A8 and E6): TRUNCATE skips row triggers, so it is refused by its own, whether it names
-- the evidence tables or reaches them by cascade.

BEGIN;

CREATE FUNCTION "femme_finding_evidence_no_truncate"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A finding''s evidence is removed only with the finding' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "FindingEvidenceSet_no_truncate" BEFORE TRUNCATE ON "FindingEvidenceSet"
  FOR EACH STATEMENT EXECUTE FUNCTION "femme_finding_evidence_no_truncate"();
CREATE TRIGGER "FindingEvidence_no_truncate" BEFORE TRUNCATE ON "FindingEvidence"
  FOR EACH STATEMENT EXECUTE FUNCTION "femme_finding_evidence_no_truncate"();

COMMIT;
