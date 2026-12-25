-- Rollback of M8.1 migration 20261208220000_notifications. Refuses while any notification or setting of hers exists.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Notification") OR EXISTS (SELECT 1 FROM "NotificationSettings") OR EXISTS (SELECT 1 FROM "NotificationCategoryControl") THEN
    RAISE EXCEPTION 'Rollback refused: notification rows exist (M8.1 plan)';
  END IF;
END $$;
DROP TABLE "NotificationDelivery";
DROP TABLE "Notification";
DROP TABLE "NotificationSettings";
DROP TABLE "NotificationCategoryControl";
DROP TYPE "NotificationDeliveryStatus";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261208220000_notifications';
COMMIT;
