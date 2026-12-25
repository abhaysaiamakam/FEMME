-- M2.5 stage C (IDN-012, TML-006): clinician and facility on healthcare interactions, and a document linked to one of
-- them. Additive nullable columns; no existing row changes. The document link is same-owner by its composite key; the
-- database also keeps both to the interaction types.

BEGIN;

ALTER TABLE "HealthEvent" ADD COLUMN "clinicianName" TEXT, ADD COLUMN "facilityName" TEXT;
ALTER TABLE "HealthEvent"
  ADD CONSTRAINT "HealthEvent_interaction_fields" CHECK (
    ("clinicianName" IS NULL AND "facilityName" IS NULL) OR "type"::text IN ('APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION')),
  ADD CONSTRAINT "HealthEvent_interaction_length" CHECK (
    ("clinicianName" IS NULL OR char_length("clinicianName") BETWEEN 1 AND 200)
    AND ("facilityName" IS NULL OR char_length("facilityName") BETWEEN 1 AND 200));
CREATE UNIQUE INDEX "HealthEvent_id_userId_key" ON "HealthEvent"("id", "userId");

ALTER TABLE "MedicalDocument" ADD COLUMN "healthEventId" TEXT;
CREATE INDEX "MedicalDocument_healthEventId_idx" ON "MedicalDocument"("healthEventId");
-- Deleting the interaction removes the link, never the document or its owner.
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_healthEventId_userId_fkey"
  FOREIGN KEY ("healthEventId", "userId") REFERENCES "HealthEvent"("id", "userId") ON DELETE SET NULL ("healthEventId") ON UPDATE CASCADE;

CREATE FUNCTION "femme_document_interaction_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."healthEventId" IS NOT NULL THEN
    -- the lock orders this against a concurrent change of the event's type
    PERFORM 1 FROM "HealthEvent" WHERE "id" = NEW."healthEventId" AND "type"::text IN ('APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION') FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A document can be linked only to an appointment, procedure or hospital admission' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "MedicalDocument_interaction_guard" BEFORE INSERT OR UPDATE OF "healthEventId" ON "MedicalDocument"
  FOR EACH ROW EXECUTE FUNCTION "femme_document_interaction_guard"();

CREATE FUNCTION "femme_event_documents_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."type"::text NOT IN ('APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION')
     AND EXISTS (SELECT 1 FROM "MedicalDocument" WHERE "healthEventId" = NEW."id") THEN
    RAISE EXCEPTION 'An event with linked documents stays an appointment, procedure or hospital admission' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "HealthEvent_documents_guard" BEFORE UPDATE OF "type" ON "HealthEvent"
  FOR EACH ROW EXECUTE FUNCTION "femme_event_documents_guard"();

COMMIT;
