-- M10.6/M10.7 stage C (plan §4): the monthly summaries read pain details (daily impact only), so they tell findings when
-- they change. Daily bleeding stays unread by any analysis (M7.4). No data changes.

BEGIN;

CREATE TRIGGER "PainDetail_finding_stale" AFTER INSERT OR DELETE ON "PainDetail" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();

CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry','FoodEntry','HydrationEntry',
               'WellbeingCheckIn','MigraineEpisode','PainDetail']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
