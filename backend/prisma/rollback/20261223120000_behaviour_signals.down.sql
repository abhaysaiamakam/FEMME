-- Rolls back M17.1. Refused while any woman has phone signals kept: they are hers.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "BehaviourDay") OR EXISTS (SELECT 1 FROM "BehaviourSetting") THEN
    RAISE EXCEPTION 'Rollback refused: behaviour signals exist';
  END IF;
END $$;
DROP TABLE "BehaviourDay";
DROP TABLE "BehaviourSetting";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261223120000_behaviour_signals';
COMMIT;
