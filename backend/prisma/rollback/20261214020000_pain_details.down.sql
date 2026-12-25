-- Rollback of 20261214020000_pain_details. Refused while any pain detail exists (it would delete what she recorded).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PainDetail") THEN
    RAISE EXCEPTION 'Rollback refused: pain details exist';
  END IF;
END $$;
DROP TABLE "PainDetailMedicine";
DROP TABLE "PainDetail";
DROP TYPE "PainMedicineResponse";
DROP TYPE "DailyImpact";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214020000_pain_details';
COMMIT;
