-- Rollback of 20261207120000_structured_dosage: drops the structured dose, route, form, reason and reported-dose columns, their checks and the enum.
-- The legacy text columns were never changed by the migration, but a dose written through the structured fields afterwards
-- also wrote its derived text there; that text stays. Refused once a structured value exists that the old shape cannot hold.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MedicationDoseLog" WHERE "reportedDoseAmount" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "Medication" WHERE "reasonText" IS NOT NULL OR "formCode" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: a reported dose, a medication reason or a medication form exists that the previous shape cannot hold';
  END IF;
END $$;
ALTER TABLE "Medication" DROP CONSTRAINT IF EXISTS "Medication_dose_check";
ALTER TABLE "Medication" DROP CONSTRAINT IF EXISTS "Medication_route_check";
ALTER TABLE "Medication" DROP CONSTRAINT IF EXISTS "Medication_form_check";
ALTER TABLE "MedicationDoseLog" DROP CONSTRAINT IF EXISTS "MedicationDoseLog_reported_dose_check";
ALTER TABLE "Medication" DROP COLUMN IF EXISTS "doseAmount", DROP COLUMN IF EXISTS "doseUnitCode", DROP COLUMN IF EXISTS "doseMapping",
  DROP COLUMN IF EXISTS "routeCode", DROP COLUMN IF EXISTS "routeVersion", DROP COLUMN IF EXISTS "formCode", DROP COLUMN IF EXISTS "formVersion",
  DROP COLUMN IF EXISTS "reasonText";
ALTER TABLE "MedicationDoseLog" DROP COLUMN IF EXISTS "reportedDoseAmount", DROP COLUMN IF EXISTS "reportedDoseUnitCode";
DROP TYPE IF EXISTS "DoseMapping";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207120000_structured_dosage';
COMMIT;
