-- M3.4 stage B (plan D6): which approved safety rule matched which of her records. Nothing is stored for a non-match.
BEGIN;

CREATE TABLE "SafetyNotice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "recordKind" VARCHAR(16) NOT NULL,
    "recordId" VARCHAR(64) NOT NULL,
    "ruleKey" VARCHAR(96) NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "level" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyNotice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyNotice_kind" CHECK ("recordKind" IN ('SYMPTOM', 'MEASUREMENT', 'CYCLE', 'BLEEDING')),
    CONSTRAINT "SafetyNotice_level" CHECK ("level" IN ('EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN'))
);

CREATE UNIQUE INDEX "SafetyNotice_recordKind_recordId_ruleKey_ruleVersion_key" ON "SafetyNotice"("recordKind", "recordId", "ruleKey", "ruleVersion");
CREATE INDEX "SafetyNotice_userId_createdAt_idx" ON "SafetyNotice"("userId", "createdAt");
ALTER TABLE "SafetyNotice" ADD CONSTRAINT "SafetyNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A notice does not outlive the record it is about.
CREATE FUNCTION "femme_safety_notice_cleanup"() RETURNS trigger AS $$
BEGIN
  DELETE FROM "SafetyNotice" WHERE "recordKind" = TG_ARGV[0] AND "recordId" = OLD."id";
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SymptomEntry_safety_notice_cleanup" AFTER DELETE ON "SymptomEntry" FOR EACH ROW EXECUTE FUNCTION "femme_safety_notice_cleanup"('SYMPTOM');
CREATE TRIGGER "Measurement_safety_notice_cleanup" AFTER DELETE ON "Measurement" FOR EACH ROW EXECUTE FUNCTION "femme_safety_notice_cleanup"('MEASUREMENT');
CREATE TRIGGER "CycleRecord_safety_notice_cleanup" AFTER DELETE ON "CycleRecord" FOR EACH ROW EXECUTE FUNCTION "femme_safety_notice_cleanup"('CYCLE');
CREATE TRIGGER "BleedingDay_safety_notice_cleanup" AFTER DELETE ON "BleedingDay" FOR EACH ROW EXECUTE FUNCTION "femme_safety_notice_cleanup"('BLEEDING');

COMMIT;
