-- M3.2 stage D: the periodic governance review (GOV-042, D13) and the weekly reminder (GOV-041, D12). Additive.
BEGIN;

CREATE TABLE "GovernanceReview" (
    "id" TEXT NOT NULL,
    "reviewedOn" DATE NOT NULL,
    "nextDueOn" DATE NOT NULL,
    "summary" VARCHAR(4000) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovernanceReview_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GovernanceReview_summary_not_blank" CHECK (btrim("summary") <> ''),
    -- quarterly (D13): the next one is due after this one and no more than a quarter later
    CONSTRAINT "GovernanceReview_quarterly" CHECK ("nextDueOn" > "reviewedOn" AND "nextDueOn" <= ("reviewedOn" + INTERVAL '3 months')::date)
);
CREATE INDEX "GovernanceReview_reviewedOn_idx" ON "GovernanceReview"("reviewedOn");
ALTER TABLE "GovernanceReview" ADD CONSTRAINT "GovernanceReview_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "StaffAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION "femme_governance_review_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Governance reviews are append-only (GOV-042)';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "GovernanceReview_append_only" BEFORE UPDATE OR DELETE ON "GovernanceReview"
  FOR EACH ROW EXECUTE FUNCTION "femme_governance_review_append_only"();

-- One reminder per ISO week, whoever runs the job: the week is the key. Counts only.
CREATE TABLE "GovernanceDigest" (
    "week" VARCHAR(8) NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "counts" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovernanceDigest_pkey" PRIMARY KEY ("week"),
    CONSTRAINT "GovernanceDigest_week_format" CHECK ("week" ~ '^[0-9]{4}-W[0-9]{2}$')
);

COMMIT;
