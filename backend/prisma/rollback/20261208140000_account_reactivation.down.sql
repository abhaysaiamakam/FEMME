-- Reverses 20261208140000_account_reactivation. Refused while any account is deactivated: it could not be reactivated.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE "status"::text = 'DEACTIVATED') THEN
    RAISE EXCEPTION 'Rollback refused: deactivated accounts exist';
  END IF;
END;
$$;

DROP TABLE "AccountReactivationToken";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208140000_account_reactivation';

COMMIT;
