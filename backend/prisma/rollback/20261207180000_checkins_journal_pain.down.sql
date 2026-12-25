-- Rollback of 20261207180000_checkins_journal_pain. Refused while a check-in, a journal entry or any pain value exists
-- (in a record or in its history): the previous shape cannot hold them.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "WellbeingCheckIn") OR EXISTS (SELECT 1 FROM "JournalEntry")
     OR EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" = 'WellbeingCheckIn')
     OR EXISTS (SELECT 1 FROM "SymptomEntry" WHERE "painScore" IS NOT NULL OR COALESCE(cardinality("painLocations"), 0) > 0)
     OR EXISTS (SELECT 1 FROM "RecordRevision" WHERE "recordTable" = 'SymptomEntry'
                 AND ("snapshot" ->> 'painScore' IS NOT NULL OR COALESCE("snapshot" ->> 'painLocations', '[]') <> '[]')) THEN
    RAISE EXCEPTION 'Rollback refused: wellbeing, journal or pain records exist';
  END IF;
END $$;
DROP TABLE "WellbeingCheckIn";
DROP TABLE "JournalEntry";
DROP TYPE "WellbeingKind";
ALTER TABLE "SymptomEntry" DROP CONSTRAINT "SymptomEntry_pain_score_range", DROP CONSTRAINT "SymptomEntry_pain_locations_check",
  DROP COLUMN "painScore", DROP COLUMN "painLocations", DROP COLUMN "painLocationsVersion";
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207180000_checkins_journal_pain';
COMMIT;
