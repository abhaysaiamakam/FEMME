-- Rollback of 20261214000000_migraine_episodes. Refused while any episode exists (it would delete what she recorded) or
-- any finding reads one.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MigraineEpisode") THEN
    RAISE EXCEPTION 'Rollback refused: migraine episodes exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" = 'MigraineEpisode') THEN
    RAISE EXCEPTION 'Rollback refused: findings read migraine episodes';
  END IF;
END $$;
DROP TABLE "MigraineEpisodeMedicine";
DROP TABLE "MigraineEpisode";
DROP TYPE "MigraineMedicineResponse";
DROP INDEX "SymptomEntry_id_userId_key";
DROP INDEX "MedicationDoseLog_id_userId_key";
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry',
               'WellbeingCheckIn']::text[];
$$ LANGUAGE sql IMMUTABLE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214000000_migraine_episodes';
COMMIT;
