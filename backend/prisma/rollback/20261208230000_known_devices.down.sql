-- Rollback of 20261208230000_known_devices. The table holds only hashes that expire anyway: losing them means the next
-- sign-in from a usual device is reported once as new.
BEGIN;
DROP TABLE "KnownDevice";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208230000_known_devices';
COMMIT;
