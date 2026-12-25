-- Rollback of 20261207100000_unit_codes: drops the unit code and mapping columns, their checks and the enum.
-- The unit text itself was never changed, so nothing of what she entered is lost.
BEGIN;
ALTER TABLE "Measurement" DROP CONSTRAINT IF EXISTS "Measurement_unit_mapping_check";
ALTER TABLE "LaboratoryResult" DROP CONSTRAINT IF EXISTS "LaboratoryResult_unit_mapping_check";
ALTER TABLE "Measurement" DROP COLUMN IF EXISTS "unitCode", DROP COLUMN IF EXISTS "unitMapping";
ALTER TABLE "LaboratoryResult" DROP COLUMN IF EXISTS "unitCode", DROP COLUMN IF EXISTS "unitMapping";
DROP TYPE IF EXISTS "UnitMapping";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207100000_unit_codes';
COMMIT;
