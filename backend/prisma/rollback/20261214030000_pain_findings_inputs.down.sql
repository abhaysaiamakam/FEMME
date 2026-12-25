-- Rollback of 20261214030000_pain_findings_inputs. Refused while any finding reads pain details.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" = 'PainDetail') THEN
    RAISE EXCEPTION 'Rollback refused: findings read pain details';
  END IF;
END $$;
DROP TRIGGER "PainDetail_finding_stale" ON "PainDetail";
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry',
               'WellbeingCheckIn','MigraineEpisode']::text[];
$$ LANGUAGE sql IMMUTABLE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214030000_pain_findings_inputs';
COMMIT;
