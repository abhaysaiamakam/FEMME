-- Steps (2026-12-23): three additive columns. Safe to run twice, and after M17.1 itself has been rolled back.
ALTER TABLE IF EXISTS "BehaviourDay" DROP COLUMN IF EXISTS "activityEntryId";
ALTER TABLE IF EXISTS "BehaviourSetting" DROP COLUMN IF EXISTS "addStepsAutomatically";
ALTER TABLE IF EXISTS "ActivityEntry" DROP COLUMN IF EXISTS "steps";
