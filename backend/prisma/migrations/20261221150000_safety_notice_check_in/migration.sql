-- H3 stage C: a safety rule can also be about a check-in she has just saved (a very low mood rating after a birth).
BEGIN;
ALTER TABLE "SafetyNotice" DROP CONSTRAINT "SafetyNotice_kind";
ALTER TABLE "SafetyNotice" ADD CONSTRAINT "SafetyNotice_kind" CHECK ("recordKind" IN ('SYMPTOM', 'MEASUREMENT', 'CYCLE', 'BLEEDING', 'CHECK_IN'));
CREATE TRIGGER "WellbeingCheckIn_safety_notice_cleanup" AFTER DELETE ON "WellbeingCheckIn" FOR EACH ROW EXECUTE FUNCTION "femme_safety_notice_cleanup"('CHECK_IN');
COMMIT;
