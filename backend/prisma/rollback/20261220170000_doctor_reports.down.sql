-- Rollback of 20261220170000_doctor_reports (M9.3): removes the report drafts and the approved reports. The files of approved reports are not removed by this script; remove the reports/ folder of private storage.
BEGIN;
DROP TRIGGER "ReportArtefact_immutable" ON "ReportArtefact";
DROP FUNCTION "report_artefact_immutable"();
DROP TABLE "ReportArtefact";
DROP TABLE "ReportDraft";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220170000_doctor_reports';
COMMIT;
