-- Rollback for 20261205180000_profile_sections (M1.5 stage B).
-- Refuses (changing nothing) once any section data, assertion or section revision exists:
-- dropping them would lose her records. No pre-existing table is altered except Medication's
-- extra unique index and the two supersede triggers on shared tables, which are removed.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ReproductiveHistory") OR EXISTS (SELECT 1 FROM "Pregnancy")
     OR EXISTS (SELECT 1 FROM "ContraceptionPeriod") OR EXISTS (SELECT 1 FROM "Allergy")
     OR EXISTS (SELECT 1 FROM "FamilyHistoryEntry") OR EXISTS (SELECT 1 FROM "LifestyleProfile")
     OR EXISTS (SELECT 1 FROM "HealthGoal") OR EXISTS (SELECT 1 FROM "ProfileSectionAssertion") THEN
    RAISE EXCEPTION 'Rollback refused: profile section data exists';
  END IF;
  IF EXISTS (SELECT 1 FROM "RecordRevision" WHERE "reasonCode"::text = 'ASSESSMENT_RECORDED'
             OR "recordTable" IN ('ReproductiveHistory', 'Pregnancy', 'ContraceptionPeriod', 'Allergy', 'FamilyHistoryEntry', 'LifestyleProfile', 'HealthGoal')) THEN
    RAISE EXCEPTION 'Rollback refused: section revisions exist';
  END IF;
END $$;

DROP TRIGGER "MedicalCondition_section_entry" ON "MedicalCondition";
DROP TRIGGER "HealthEvent_section_entry" ON "HealthEvent";

DROP TABLE "ProfileSectionAssertion";
DROP TABLE "HealthGoal";
DROP TABLE "LifestyleProfile";
DROP TABLE "FamilyHistoryEntry";
DROP TABLE "Allergy";
DROP TABLE "ContraceptionPeriod";
DROP TABLE "Pregnancy";
DROP TABLE "ReproductiveHistory";

DROP FUNCTION "femme_section_entry_recorded"();
DROP FUNCTION "femme_section_assertion_guard"();
DROP FUNCTION "femme_section_has_contradicting_entry"(text, "ProfileSection");
DROP FUNCTION "femme_section_lock"(text, text);
DROP FUNCTION "femme_goal_guard"();
DROP FUNCTION "femme_allergy_guard"();
DROP FUNCTION "femme_contraception_guard"();
DROP FUNCTION "femme_pregnancy_guard"();
DROP FUNCTION "femme_text_normalize"();
DROP FUNCTION "femme_revision_actor_kind"();
DROP FUNCTION "femme_revision_reason"();
DROP FUNCTION "femme_normalized_text"(text);
DROP FUNCTION "femme_partial_dates_reversed"(date, "DatePrecision", date, "DatePrecision");
DROP FUNCTION "femme_partial_date_end"(date, "DatePrecision");
DROP FUNCTION "femme_partial_date_valid"(date, "DatePrecision");

DROP INDEX "Medication_id_userId_key";

DROP TYPE "AssertionSupersededReason";
DROP TYPE "AssertionKind";
DROP TYPE "ProfileSection";
DROP TYPE "GoalStatus";
DROP TYPE "StressLevel";
DROP TYPE "AlcoholUse";
DROP TYPE "SmokingStatus";
DROP TYPE "SleepQuality";
DROP TYPE "DietPattern";
DROP TYPE "ActivityLevel";
DROP TYPE "Relative";
DROP TYPE "AssessmentReporter";
DROP TYPE "AllergyClinicalStatus";
DROP TYPE "AllergyAssessment";
DROP TYPE "AllergyAssertion";
DROP TYPE "AllergySeverity";
DROP TYPE "AllergyCategory";
DROP TYPE "ContraceptionMethod";
DROP TYPE "DeliveryMode";
DROP TYPE "OutcomeBasis";
DROP TYPE "PregnancyOutcome";
DROP TYPE "PregnancyStatus";
DROP TYPE "DatePrecision";

-- Remove ASSESSMENT_RECORDED (PostgreSQL can't drop an enum value): rebuild the type.
ALTER TYPE "RevisionReason" RENAME TO "RevisionReason_m15b";
CREATE TYPE "RevisionReason" AS ENUM ('USER_EDIT', 'USER_CORRECTION', 'STATUS_CHANGE', 'LINKED_RECORD_REMOVED');
ALTER TABLE "RecordRevision" ALTER COLUMN "reasonCode" TYPE "RevisionReason" USING "reasonCode"::text::"RevisionReason";
DROP TYPE "RevisionReason_m15b";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261205180000_profile_sections';

COMMIT;
