-- Rollback of 20261221090000_pregnancy_tools (H3 stage A): removes appointments, movement counts, contractions and the checklist and birth plan.
-- Revision rows kept for appointments and plan lines are removed with them.
BEGIN;
DELETE FROM "RecordRevision" WHERE "recordTable" IN ('Appointment', 'PlanItem');
DROP TABLE "PlanItem";
DROP TABLE "Contraction";
DROP TABLE "MovementSession";
DROP TABLE "Appointment";
DROP FUNCTION "femme_planitem_fixed"();
DROP FUNCTION "femme_contraction_fixed"();
DROP FUNCTION "femme_movementsession_fixed"();
DROP FUNCTION "femme_appointment_fixed"();
DROP TYPE "PlanItemKind";
DROP TYPE "AppointmentStatus";
DROP TYPE "AppointmentKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221090000_pregnancy_tools';
COMMIT;
