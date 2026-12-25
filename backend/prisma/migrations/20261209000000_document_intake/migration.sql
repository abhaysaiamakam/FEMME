-- M5.2 stage A (ADR-076): medical certificates, her own identical uploads, and the rule that a medication's
-- prescription document is a prescription of the same person, held by the database now that a type can change.

-- IF NOT EXISTS: the rollback leaves the value behind, so applying again must not fail.
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'MEDICAL_CERTIFICATE';

CREATE INDEX "MedicalDocument_userId_checksum_idx" ON "MedicalDocument"("userId", "checksum");

-- Checked at commit, so that older rules keep their own errors. The document row is locked while it is read, so a
-- type change running at the same time is seen.
CREATE FUNCTION "femme_prescription_link_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."prescriptionDocumentId" IS NOT NULL THEN
    PERFORM 1 FROM "Medication" m WHERE m."id" = NEW."id" AND m."prescriptionDocumentId" = NEW."prescriptionDocumentId";
    IF FOUND THEN
      PERFORM 1 FROM "MedicalDocument" d
        WHERE d."id" = NEW."prescriptionDocumentId" AND d."type"::text = 'PRESCRIPTION' AND d."userId" = NEW."userId"
        FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'femme_prescription_link: a medication may point only to a prescription document of the same person'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Medication_prescription_link_guard"
  AFTER INSERT OR UPDATE OF "prescriptionDocumentId", "userId" ON "Medication"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "femme_prescription_link_guard"();

CREATE FUNCTION "femme_linked_prescription_guard"() RETURNS trigger AS $$
BEGIN
  IF OLD."type"::text = 'PRESCRIPTION' THEN
    PERFORM 1 FROM "MedicalDocument" d WHERE d."id" = NEW."id" AND d."type"::text <> 'PRESCRIPTION';
    IF FOUND AND EXISTS (SELECT 1 FROM "Medication" m WHERE m."prescriptionDocumentId" = NEW."id") THEN
      RAISE EXCEPTION 'femme_prescription_link: a document that a medication points to stays a prescription'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "MedicalDocument_linked_prescription_guard"
  AFTER UPDATE OF "type" ON "MedicalDocument"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "femme_linked_prescription_guard"();
