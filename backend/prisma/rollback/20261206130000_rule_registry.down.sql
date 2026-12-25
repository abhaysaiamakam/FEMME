-- Rollback of M3.3 migration 20261206130000_rule_registry.
-- Refuses, changing nothing, once any rule row exists: governed rules are never
-- dropped silently. Otherwise drops the four tables, their functions and enums.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "RuleDefinition")
     OR EXISTS (SELECT 1 FROM "RuleVersion")
     OR EXISTS (SELECT 1 FROM "RuleVersionEvidence")
     OR EXISTS (SELECT 1 FROM "RuleUsage") THEN
    RAISE EXCEPTION 'Rollback refused: rule registry rows exist (M3.3 plan §6)';
  END IF;
END $$;

DROP TABLE "RuleUsage";
DROP TABLE "RuleVersionEvidence";
DROP TABLE "RuleVersion";
DROP TABLE "RuleDefinition";
DROP FUNCTION "femme_rule_usage_guard"();
DROP FUNCTION "femme_rule_definition_freeze"();
DROP FUNCTION "femme_rule_citation_guard"();
DROP FUNCTION "femme_rule_version_delete"();
DROP FUNCTION "femme_rule_version_update"();
DROP FUNCTION "femme_rule_version_transition"();
DROP FUNCTION "femme_rule_version_insert"();
DROP FUNCTION "femme_rule_version_hash"();
DROP TYPE "RuleUsageConsumerType";
DROP TYPE "RuleVersionStatus";
DROP TYPE "RuleKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206130000_rule_registry';

COMMIT;
