-- H4 stage A (M9.6): her notes about an appointment (questions, what was said, follow-ups, medicine changes she was told about).
BEGIN;
CREATE TYPE "AppointmentNoteKind" AS ENUM ('QUESTION', 'VISIT_SUMMARY', 'FOLLOW_UP', 'MEDICINE_CHANGE');

CREATE UNIQUE INDEX "Appointment_id_userId_key" ON "Appointment"("id", "userId");

CREATE TABLE "AppointmentNote" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "kind" "AppointmentNoteKind" NOT NULL,
  "text" VARCHAR(500) NOT NULL,
  "done" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AppointmentNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AppointmentNote_text_not_blank" CHECK (length(btrim("text")) > 0),
  CONSTRAINT "AppointmentNote_position_range" CHECK ("position" BETWEEN 0 AND 1000)
);
ALTER TABLE "AppointmentNote"
  ADD CONSTRAINT "AppointmentNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "AppointmentNote_appointmentId_userId_fkey" FOREIGN KEY ("appointmentId", "userId") REFERENCES "Appointment"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "AppointmentNote_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "AppointmentNote_appointmentId_kind_position_idx" ON "AppointmentNote"("appointmentId", "kind", "position");
CREATE INDEX "AppointmentNote_userId_idx" ON "AppointmentNote"("userId");

-- Whose it is, and which appointment it is about, never changes.
CREATE FUNCTION "femme_appointmentnote_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."appointmentId" <> OLD."appointmentId" OR NEW."kind" <> OLD."kind" THEN
    RAISE EXCEPTION 'An AppointmentNote keeps its owner, its appointment and its kind' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "AppointmentNote_fixed" BEFORE UPDATE ON "AppointmentNote" FOR EACH ROW EXECUTE FUNCTION "femme_appointmentnote_fixed"();
CREATE TRIGGER "AppointmentNote_provenance_guard" BEFORE INSERT OR UPDATE ON "AppointmentNote" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "AppointmentNote_revision_capture" BEFORE UPDATE ON "AppointmentNote" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "AppointmentNote_revision_cleanup" AFTER DELETE ON "AppointmentNote" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
COMMIT;
