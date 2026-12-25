-- Reverses 20261208110000_duplicate_set_aside. Set-aside records COUNT AGAIN afterwards: no record is lost, her choices
-- stop applying. The decision log keeps its rows and their "keptId". Refused while any record is set aside unless the person running it says
-- so first, in the same session:  SET femme.rollback_loses_choices = 'yes';

BEGIN;

DO $$
DECLARE
  t text;
  r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['CycleRecord', 'SymptomEntry', 'Measurement', 'LaboratoryResult'] LOOP
    FOR r IN EXECUTE format('SELECT "id", "userId" FROM %I WHERE "duplicateOfId" IS NOT NULL', t) LOOP
      IF current_setting('femme.rollback_loses_choices', true) IS DISTINCT FROM 'yes' THEN
        RAISE EXCEPTION 'Rollback refused: records are set aside; they would count again';
      END IF;
      -- Findings calculated without this record are no longer right.
      PERFORM "femme_finding_mark_stale"(r."userId", t, r."id");
    END LOOP;
  END LOOP;

  FOREACH t IN ARRAY ARRAY['CycleRecord', 'SymptomEntry', 'Measurement', 'LaboratoryResult'] LOOP
    EXECUTE format('DROP TRIGGER %I ON %I', t || '_set_aside_guard', t);
    EXECUTE format('DROP TRIGGER %I ON %I', t || '_set_aside_stale', t);
    EXECUTE format('DROP INDEX %I', t || '_set_aside_idx');
  END LOOP;
END;
$$;

DROP TRIGGER "Measurement_set_aside_pair_check" ON "Measurement";
DROP FUNCTION "femme_set_aside_pair_check"();
DROP FUNCTION "femme_set_aside_stale"();
DROP FUNCTION "femme_set_aside_guard"();

ALTER TABLE "CycleRecord" DROP COLUMN "duplicateOfId";
ALTER TABLE "SymptomEntry" DROP COLUMN "duplicateOfId";
ALTER TABLE "Measurement" DROP COLUMN "duplicateOfId";
ALTER TABLE "LaboratoryResult" DROP COLUMN "duplicateOfId";

ALTER TABLE "DuplicateDecision" DROP CONSTRAINT "DuplicateDecision_choice_available";
-- "keptId" stays: the log keeps what she chose, and the migration can be applied again.
-- NOT VALID: earlier "same thing" rows stay in the log; no new ones can be written.
ALTER TABLE "DuplicateDecision" ADD CONSTRAINT "DuplicateDecision_choice_available" CHECK ("choice" = 'KEEP_BOTH') NOT VALID;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208110000_duplicate_set_aside';

COMMIT;
