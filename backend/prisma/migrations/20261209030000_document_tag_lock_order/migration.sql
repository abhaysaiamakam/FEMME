-- M5.2 stage D: one lock order for everything that removes tags. The unused-tag cleanup took the per-person lock only at
-- commit, after the rows were locked, so two deletions (a document and the condition its tag names, or a tag removal and
-- that condition) could each wait for the other. The order everywhere is now: the document or condition row, then the
-- per-person lock, then tag rows. Taken by the database, so that every path of deletion has it.

CREATE FUNCTION "femme_tag_lock_before_delete"() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('document-tags:' || OLD."userId"));
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MedicalDocument_tag_lock_order"
  BEFORE DELETE ON "MedicalDocument"
  FOR EACH ROW EXECUTE FUNCTION "femme_tag_lock_before_delete"();

CREATE TRIGGER "MedicalCondition_tag_lock_order"
  BEFORE DELETE ON "MedicalCondition"
  FOR EACH ROW EXECUTE FUNCTION "femme_tag_lock_before_delete"();
