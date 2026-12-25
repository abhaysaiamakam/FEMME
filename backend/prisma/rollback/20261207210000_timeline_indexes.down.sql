-- Rollback of 20261207210000_timeline_indexes: indexes only, no data involved.
BEGIN;
DROP INDEX IF EXISTS "SleepEntry_timeline_idx";
DROP INDEX IF EXISTS "ActivityEntry_timeline_idx";
DROP INDEX IF EXISTS "FoodEntry_timeline_idx";
DROP INDEX IF EXISTS "HydrationEntry_timeline_idx";
DROP INDEX IF EXISTS "WellbeingCheckIn_timeline_idx";
DROP INDEX IF EXISTS "JournalEntry_timeline_idx";
DROP INDEX IF EXISTS "Measurement_timeline_idx";
DROP INDEX IF EXISTS "SymptomEntry_timeline_idx";
DROP INDEX IF EXISTS "SymptomEntry_timeline_end_idx";
DROP INDEX IF EXISTS "MedicationDoseLog_timeline_idx";
DROP INDEX IF EXISTS "ReproductiveObservation_timeline_idx";
DROP INDEX IF EXISTS "BleedingDay_timeline_idx";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207210000_timeline_indexes';
COMMIT;
