-- M9.3 (doctor-ready reports, frozen plan 2026-12-20): the report she is preparing, and the report exactly as she approved it.
CREATE TABLE "ReportDraft" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" VARCHAR(16) NOT NULL,
  "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
  "selection" JSONB NOT NULL,
  "model" JSONB,
  "modelHash" CHAR(64),
  "approvedHash" CHAR(64),
  "approvedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "failureCode" VARCHAR(48),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReportDraft_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReportDraft_purpose_known" CHECK ("purpose" IN ('APPOINTMENT', 'MY_SUMMARY', 'CONDITION', 'FERTILITY', 'PREGNANCY')),
  CONSTRAINT "ReportDraft_status_known" CHECK ("status" IN ('DRAFT', 'APPROVED', 'RENDERING', 'READY', 'FAILED', 'EXPIRED', 'SUPERSEDED')),
  -- CLN-040: approval names a hash, and there is no approval without one
  CONSTRAINT "ReportDraft_approval_agrees" CHECK (("approvedHash" IS NULL) = ("approvedAt" IS NULL)),
  -- a status past DRAFT is only reachable through approval
  CONSTRAINT "ReportDraft_approved_status" CHECK ("status" IN ('DRAFT', 'EXPIRED', 'SUPERSEDED') OR "approvedHash" IS NOT NULL),
  CONSTRAINT "ReportDraft_version_positive" CHECK ("version" >= 1)
);
CREATE INDEX "ReportDraft_userId_status_updatedAt_idx" ON "ReportDraft"("userId", "status", "updatedAt");
CREATE INDEX "ReportDraft_expiresAt_idx" ON "ReportDraft"("expiresAt");
ALTER TABLE "ReportDraft" ADD CONSTRAINT "ReportDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ReportArtefact" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "draftId" TEXT NOT NULL,
  "modelHash" CHAR(64) NOT NULL,
  "pdfSha256" CHAR(64) NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "pageCount" INTEGER NOT NULL,
  "language" VARCHAR(8) NOT NULL,
  "storageKey" VARCHAR(120) NOT NULL,
  "purpose" VARCHAR(16) NOT NULL,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportArtefact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReportArtefact_limits" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 15728640 AND "pageCount" BETWEEN 1 AND 60),
  CONSTRAINT "ReportArtefact_key_in_reports" CHECK ("storageKey" LIKE 'reports/%')
);
CREATE UNIQUE INDEX "ReportArtefact_draftId_key" ON "ReportArtefact"("draftId");
CREATE INDEX "ReportArtefact_userId_generatedAt_idx" ON "ReportArtefact"("userId", "generatedAt");
ALTER TABLE "ReportArtefact" ADD CONSTRAINT "ReportArtefact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportArtefact" ADD CONSTRAINT "ReportArtefact_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "ReportDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CLN-041: an approved report never changes: its content columns cannot be rewritten
CREATE FUNCTION "report_artefact_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."modelHash" <> OLD."modelHash" OR NEW."pdfSha256" <> OLD."pdfSha256" OR NEW."storageKey" <> OLD."storageKey" OR NEW."sizeBytes" <> OLD."sizeBytes" OR NEW."pageCount" <> OLD."pageCount" OR NEW."userId" <> OLD."userId" THEN
    RAISE EXCEPTION 'An approved report is never changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ReportArtefact_immutable" BEFORE UPDATE ON "ReportArtefact" FOR EACH ROW EXECUTE FUNCTION "report_artefact_immutable"();
