-- TD-98 (found in M2.4 stage C): the first correction of a record created before revision history writes a
-- MIGRATION_BASELINE snapshot, and findings that used the record stayed CURRENT, because only PRIOR_STATE snapshots
-- marked them. No migration writes baseline snapshots: the capture trigger does, on a real change. Every revision now
-- marks. Findings already left current that way are marked here. No record or revision is changed.
-- Rollback: prisma/rollback/20261208120000_baseline_revision_stale.down.sql

BEGIN;

CREATE OR REPLACE FUNCTION "femme_finding_stale_on_revision"() RETURNS trigger AS $$
BEGIN
  PERFORM "femme_finding_mark_stale"(NEW."userId", NEW."recordTable", NEW."recordId");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- The two times come from different clocks and zones, so a day of margin is allowed. Marking one finding too many only
-- makes it be calculated again.
WITH hit AS (
  SELECT DISTINCT f."id"
  FROM "RecordRevision" r
  JOIN "FindingInput" fi ON fi."userId" = r."userId" AND fi."recordTable" = r."recordTable" AND (fi."wholeTable" OR fi."recordId" = r."recordId")
  JOIN "Finding" f ON f."id" = fi."findingId"
  WHERE r."snapshotKind" = 'MIGRATION_BASELINE' AND f."status" = 'CURRENT' AND f."computedAt" <= r."createdAt" + interval '1 day'
), marked AS (
  UPDATE "Finding" f SET "status" = 'STALE' WHERE f."id" IN (SELECT "id" FROM hit)
  RETURNING f."id"
)
INSERT INTO "OutboxEvent" ("id", "type", "dedupeKey", "payload", "updatedAt")
SELECT 'obx_' || replace(gen_random_uuid()::text, '-', ''), 'finding.stale', marked."id", jsonb_build_object('findingId', marked."id"), now()
FROM marked
ON CONFLICT ("type", "dedupeKey") DO NOTHING;

COMMIT;
