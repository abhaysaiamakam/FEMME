-- Rollback of 20261207160000_sleep_activity. Refused while any sleep or activity entry exists (it would delete her
-- records) or a finding names one of the tables.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SleepEntry") OR EXISTS (SELECT 1 FROM "ActivityEntry")
     OR EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" IN ('SleepEntry', 'ActivityEntry')) THEN
    RAISE EXCEPTION 'Rollback refused: sleep or activity records exist';
  END IF;
END $$;
DROP TABLE "SleepEntry";
DROP TABLE "ActivityEntry";
DROP TYPE "ActivityEffort";
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207160000_sleep_activity';
COMMIT;
