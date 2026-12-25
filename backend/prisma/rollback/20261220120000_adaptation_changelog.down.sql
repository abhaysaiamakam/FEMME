-- Rollback of 20261220120000_adaptation_changelog (M14.2): removes the actor and reason columns and the AUTO_APPLIED value
-- (rows of that kind are removed; the preferences they applied stay, as ordinary values).
BEGIN;
DELETE FROM "PreferenceChange" WHERE "kind" = 'AUTO_APPLIED';
ALTER TABLE "PreferenceChange" DROP CONSTRAINT "PreferenceChange_engine_has_reason";
ALTER TABLE "PreferenceChange" DROP CONSTRAINT "PreferenceChange_actor_known";
ALTER TABLE "PreferenceChange" DROP COLUMN "reason", DROP COLUMN "actor";
ALTER TYPE "PreferenceChangeKind" RENAME TO "PreferenceChangeKind_old";
CREATE TYPE "PreferenceChangeKind" AS ENUM ('SET', 'CLEARED', 'SUGGESTED', 'ACCEPTED', 'REJECTED', 'RESET', 'REVERTED');
ALTER TABLE "PreferenceChange" ALTER COLUMN "kind" TYPE "PreferenceChangeKind" USING "kind"::text::"PreferenceChangeKind";
DROP TYPE "PreferenceChangeKind_old";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261220120000_adaptation_changelog';
COMMIT;
