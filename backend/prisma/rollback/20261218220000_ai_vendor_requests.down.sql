-- Rolls back M13.1 stage D. Refused while any pointer exists: dropping one would lose the only record that a provider holds her words.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AiVendorRequest") THEN
    RAISE EXCEPTION 'Rollback refused: provider requests awaiting deletion exist';
  END IF;
END $$;
DROP TABLE "AiVendorRequest";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261218220000_ai_vendor_requests';
COMMIT;
