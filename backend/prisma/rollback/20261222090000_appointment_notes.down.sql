-- Rollback of 20261222090000_appointment_notes (H4 stage A): removes her appointment notes and the revisions kept for them.
BEGIN;
DELETE FROM "RecordRevision" WHERE "recordTable" = 'AppointmentNote';
DROP TABLE "AppointmentNote";
DROP FUNCTION "femme_appointmentnote_fixed"();
DROP INDEX "Appointment_id_userId_key";
DROP TYPE "AppointmentNoteKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222090000_appointment_notes';
COMMIT;
