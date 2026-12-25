-- M3.1 corrective stage (acceptance audit findings F1 to F3, 2026-12-06).
-- Additive: new rules on the tables of 20261206110000_governance_registries.
-- No data is changed; no table or column is added or dropped.
BEGIN;

-- F1. A version's status only moves forward. The only way back is
-- IN_REVIEW to DRAFT (changes requested). Without this, an APPROVED version
-- could be set back to DRAFT, edited, and approved again on its old review.
CREATE FUNCTION "femme_content_version_transition"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'DRAFT'     AND NEW."status" = 'IN_REVIEW')
    OR (OLD."status" = 'IN_REVIEW' AND NEW."status" IN ('DRAFT', 'APPROVED'))
    OR (OLD."status" = 'APPROVED'  AND NEW."status" IN ('PUBLISHED', 'RETIRED'))
    OR (OLD."status" = 'PUBLISHED' AND NEW."status" = 'RETIRED')
  ) THEN
    RAISE EXCEPTION 'This content version status change is not allowed (GOV-022)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentVersion_transition_guard" BEFORE UPDATE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_version_transition"();

-- F1 (part 2). An approval stamp exists only once the version is approved, so a
-- version sent back to DRAFT carries none and needs a new review.
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_approval_stamp_only_when_approved"
  CHECK ("status" IN ('APPROVED', 'PUBLISHED', 'RETIRED')
         OR ("approvedAt" IS NULL AND "lastReviewedOn" IS NULL AND "nextReviewDueOn" IS NULL));

-- F2 and F3. The item's identity and governed metadata are frozen once any of
-- its versions is past DRAFT. A different class, domain or specialty is a new
-- item. Changing the class of a clinical conclusion could otherwise let it be
-- published (M3.1 plan D2).
CREATE FUNCTION "femme_content_item_freeze"() RETURNS trigger AS $$
BEGIN
  IF (NEW."key" IS DISTINCT FROM OLD."key"
      OR NEW."contentClass" IS DISTINCT FROM OLD."contentClass"
      OR NEW."language" IS DISTINCT FROM OLD."language"
      OR NEW."healthDomain" IS DISTINCT FROM OLD."healthDomain"
      OR NEW."specialty" IS DISTINCT FROM OLD."specialty")
     AND EXISTS (SELECT 1 FROM "ContentVersion" WHERE "contentItemId" = OLD."id" AND "status" <> 'DRAFT') THEN
    RAISE EXCEPTION 'A content item cannot change once a version is past DRAFT (GOV-022)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ContentItem_freeze_guard" BEFORE UPDATE ON "ContentItem"
  FOR EACH ROW EXECUTE FUNCTION "femme_content_item_freeze"();

COMMIT;
