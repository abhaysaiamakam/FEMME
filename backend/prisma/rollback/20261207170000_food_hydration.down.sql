-- Rollback of 20261207170000_food_hydration. Refused while any food or drink entry exists (it would delete her
-- records) or a finding names one of the tables.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FoodEntry") OR EXISTS (SELECT 1 FROM "HydrationEntry")
     OR EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" IN ('FoodEntry', 'HydrationEntry')) THEN
    RAISE EXCEPTION 'Rollback refused: food or drink records exist';
  END IF;
END $$;
DROP TABLE "FoodEntry";
DROP TABLE "HydrationEntry";
DROP TYPE "MealType";
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207170000_food_hydration';
COMMIT;
