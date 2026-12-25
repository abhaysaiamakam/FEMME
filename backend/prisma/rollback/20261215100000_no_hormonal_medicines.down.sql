-- Rollback of 20261215100000_no_hormonal_medicines. Refused while anyone has made the statement or a finding reads it.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "NoHormonalMedicinesStatement") THEN
    RAISE EXCEPTION 'Rollback refused: statements exist';
  END IF;
  IF EXISTS (SELECT 1 FROM "FindingInput" WHERE "recordTable" = 'NoHormonalMedicinesStatement') THEN
    RAISE EXCEPTION 'Rollback refused: findings read the statement';
  END IF;
END $$;
DROP TRIGGER "NoHormonalMedicinesStatement_finding_stale" ON "NoHormonalMedicinesStatement";
CREATE OR REPLACE FUNCTION "femme_finding_unrevisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['MedicalDocument','ProfileSectionAssertion','PeriodsStoppedStatement']::text[];
$$ LANGUAGE sql IMMUTABLE;
DROP TABLE "NoHormonalMedicinesStatement";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261215100000_no_hormonal_medicines';
COMMIT;
