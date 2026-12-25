-- M1.5 stage B: typed profile sections (ADR-045, ADR-046, ADR-047; plan §3.3–3.8).
-- * ReproductiveHistory, Pregnancy, ContraceptionPeriod, Allergy, FamilyHistoryEntry, LifestyleProfile,
--   HealthGoal: owned, provenance (no defaults), revision-tracked, deleted with the account.
-- * ProfileSectionAssertion: append-only "none known" / "prefer not to say", superseded by entries.
-- * Composite owner FKs to Medication with ON DELETE SET NULL ("medicationId") (TD-50).
-- * RevisionReason gains ASSESSMENT_RECORDED (server-chosen for allergy assessments).
-- No existing data changes. Wrapped in a transaction (TD-31).
-- Rollback: prisma/rollback/20261205180000_profile_sections.down.sql

BEGIN;

-- CreateEnum
CREATE TYPE "DatePrecision" AS ENUM ('DATETIME', 'DAY', 'MONTH', 'YEAR', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PregnancyStatus" AS ENUM ('ONGOING', 'ENDED');

-- CreateEnum
CREATE TYPE "PregnancyOutcome" AS ENUM ('LIVE_BIRTH', 'STILLBIRTH', 'MISCARRIAGE', 'ECTOPIC', 'MOLAR', 'TERMINATION', 'UNDISCLOSED', 'MIXED', 'OTHER');

-- CreateEnum
CREATE TYPE "OutcomeBasis" AS ENUM ('STATED', 'DERIVED');

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('VAGINAL', 'ASSISTED_VAGINAL', 'CAESAREAN');

-- CreateEnum
CREATE TYPE "ContraceptionMethod" AS ENUM ('COMBINED_PILL', 'PROGESTOGEN_ONLY_PILL', 'HORMONAL_IUD', 'COPPER_IUD', 'IMPLANT', 'INJECTION', 'PATCH', 'VAGINAL_RING', 'CONDOM', 'DIAPHRAGM', 'FERTILITY_AWARENESS', 'STERILISATION', 'EMERGENCY', 'OTHER');

-- CreateEnum
CREATE TYPE "AllergyCategory" AS ENUM ('DRUG', 'FOOD', 'ENVIRONMENTAL', 'INSECT', 'LATEX', 'OTHER');

-- CreateEnum
CREATE TYPE "AllergySeverity" AS ENUM ('MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING');

-- CreateEnum
CREATE TYPE "AllergyAssertion" AS ENUM ('SUSPECTED', 'REACTION_REPORTED');

-- CreateEnum
CREATE TYPE "AllergyAssessment" AS ENUM ('CONFIRMED', 'REFUTED');

-- CreateEnum
CREATE TYPE "AllergyClinicalStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AssessmentReporter" AS ENUM ('PATIENT', 'CLINICIAN');

-- CreateEnum
CREATE TYPE "Relative" AS ENUM ('MOTHER', 'FATHER', 'SISTER', 'BROTHER', 'DAUGHTER', 'SON', 'MATERNAL_GRANDMOTHER', 'MATERNAL_GRANDFATHER', 'PATERNAL_GRANDMOTHER', 'PATERNAL_GRANDFATHER', 'AUNT', 'UNCLE', 'COUSIN', 'OTHER');

-- CreateEnum
CREATE TYPE "ActivityLevel" AS ENUM ('SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'VERY_ACTIVE');

-- CreateEnum
CREATE TYPE "DietPattern" AS ENUM ('OMNIVORE', 'VEGETARIAN', 'VEGAN', 'PESCATARIAN', 'OTHER');

-- CreateEnum
CREATE TYPE "SleepQuality" AS ENUM ('POOR', 'FAIR', 'GOOD');

-- CreateEnum
CREATE TYPE "SmokingStatus" AS ENUM ('NEVER', 'FORMER', 'CURRENT');

-- CreateEnum
CREATE TYPE "AlcoholUse" AS ENUM ('NONE', 'OCCASIONAL', 'WEEKLY', 'DAILY');

-- CreateEnum
CREATE TYPE "StressLevel" AS ENUM ('LOW', 'MODERATE', 'HIGH');

-- CreateEnum
CREATE TYPE "GoalStatus" AS ENUM ('ACTIVE', 'ACHIEVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProfileSection" AS ENUM ('ALLERGIES', 'MEDICAL_HISTORY', 'PREGNANCIES', 'CONTRACEPTION', 'FAMILY_HISTORY', 'REPRODUCTIVE_HISTORY', 'LIFESTYLE');

-- CreateEnum
CREATE TYPE "AssertionKind" AS ENUM ('NONE_KNOWN', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "AssertionSupersededReason" AS ENUM ('REPLACED', 'ENTRY_ADDED', 'WITHDRAWN');

-- AlterEnum
ALTER TYPE "RevisionReason" ADD VALUE 'ASSESSMENT_RECORDED';

-- CreateTable
CREATE TABLE "ReproductiveHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "menarcheAgeYears" INTEGER,
    "menarcheOn" DATE,
    "menarchePrecision" "DatePrecision",
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReproductiveHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pregnancy" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "PregnancyStatus" NOT NULL,
    "startedOn" DATE,
    "startedPrecision" "DatePrecision",
    "endedOn" DATE,
    "endedPrecision" "DatePrecision",
    "plurality" INTEGER,
    "outcome" "PregnancyOutcome",
    "outcomeBasis" "OutcomeBasis",
    "outcomeDetail" TEXT,
    "gestationWeeksAtEnd" INTEGER,
    "deliveryMode" "DeliveryMode",
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pregnancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContraceptionPeriod" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "method" "ContraceptionMethod" NOT NULL,
    "methodDetail" TEXT,
    "startedOn" DATE,
    "startedPrecision" "DatePrecision" NOT NULL,
    "isCurrent" BOOLEAN NOT NULL,
    "endedOn" DATE,
    "endedPrecision" "DatePrecision",
    "medicationId" TEXT,
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContraceptionPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allergy" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "substance" TEXT NOT NULL,
    "substanceNormalized" TEXT NOT NULL DEFAULT '',
    "code" TEXT,
    "category" "AllergyCategory" NOT NULL,
    "reaction" TEXT,
    "severity" "AllergySeverity",
    "assertion" "AllergyAssertion" NOT NULL,
    "assessment" "AllergyAssessment",
    "assessedOn" DATE,
    "assessedPrecision" "DatePrecision",
    "assessmentReportedBy" "AssessmentReporter",
    "assessmentNote" TEXT,
    "clinicalStatus" "AllergyClinicalStatus",
    "onsetOn" DATE,
    "onsetPrecision" "DatePrecision",
    "medicationId" TEXT,
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Allergy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyHistoryEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relative" "Relative" NOT NULL,
    "relativeDetail" TEXT,
    "conditionText" TEXT NOT NULL,
    "conditionCode" TEXT,
    "onsetAgeYears" INTEGER,
    "notes" TEXT,
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FamilyHistoryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LifestyleProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "activityLevel" "ActivityLevel",
    "dietPattern" "DietPattern",
    "dietDetail" TEXT,
    "typicalSleepHours" DECIMAL(3,1),
    "sleepQuality" "SleepQuality",
    "smokingStatus" "SmokingStatus",
    "alcoholUse" "AlcoholUse",
    "occupationStress" "StressLevel",
    "occupationNote" TEXT,
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifestyleProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "goalKey" TEXT NOT NULL,
    "customText" TEXT,
    "customTextNormalized" TEXT,
    "status" "GoalStatus" NOT NULL,
    "achievedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCorrectedAt" TIMESTAMP(3),
    "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileSectionAssertion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "section" "ProfileSection" NOT NULL,
    "kind" "AssertionKind" NOT NULL,
    "assertedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),
    "supersededReason" "AssertionSupersededReason",
    "source" "RecordSource" NOT NULL,
    "verification" "VerificationStatus" NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,

    CONSTRAINT "ProfileSectionAssertion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReproductiveHistory_userId_key" ON "ReproductiveHistory"("userId");

-- CreateIndex
CREATE INDEX "Pregnancy_userId_status_idx" ON "Pregnancy"("userId", "status");

-- CreateIndex
CREATE INDEX "ContraceptionPeriod_userId_isCurrent_idx" ON "ContraceptionPeriod"("userId", "isCurrent");

-- CreateIndex
CREATE INDEX "Allergy_userId_clinicalStatus_idx" ON "Allergy"("userId", "clinicalStatus");

-- CreateIndex
CREATE INDEX "FamilyHistoryEntry_userId_idx" ON "FamilyHistoryEntry"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LifestyleProfile_userId_key" ON "LifestyleProfile"("userId");

-- CreateIndex
CREATE INDEX "HealthGoal_userId_status_idx" ON "HealthGoal"("userId", "status");

-- CreateIndex
CREATE INDEX "ProfileSectionAssertion_userId_section_idx" ON "ProfileSectionAssertion"("userId", "section");

-- CreateIndex
CREATE UNIQUE INDEX "Medication_id_userId_key" ON "Medication"("id", "userId");

-- AddForeignKey
ALTER TABLE "ReproductiveHistory" ADD CONSTRAINT "ReproductiveHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pregnancy" ADD CONSTRAINT "Pregnancy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContraceptionPeriod" ADD CONSTRAINT "ContraceptionPeriod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContraceptionPeriod" ADD CONSTRAINT "ContraceptionPeriod_medicationId_userId_fkey" FOREIGN KEY ("medicationId", "userId") REFERENCES "Medication"("id", "userId") ON DELETE SET NULL ("medicationId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allergy" ADD CONSTRAINT "Allergy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allergy" ADD CONSTRAINT "Allergy_medicationId_userId_fkey" FOREIGN KEY ("medicationId", "userId") REFERENCES "Medication"("id", "userId") ON DELETE SET NULL ("medicationId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyHistoryEntry" ADD CONSTRAINT "FamilyHistoryEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LifestyleProfile" ADD CONSTRAINT "LifestyleProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthGoal" ADD CONSTRAINT "HealthGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileSectionAssertion" ADD CONSTRAINT "ProfileSectionAssertion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Partial dates (ADR-046): calendar precisions only for section fields.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "femme_partial_date_valid"(d date, p "DatePrecision") RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p IS NULL THEN d IS NULL
    WHEN p = 'UNKNOWN' THEN d IS NULL
    WHEN p = 'DATETIME' THEN false
    WHEN d IS NULL OR d < DATE '1900-01-01' THEN false
    WHEN p = 'DAY' THEN true
    WHEN p = 'MONTH' THEN extract(day FROM d) = 1
    WHEN p = 'YEAR' THEN extract(day FROM d) = 1 AND extract(month FROM d) = 1
  END
$$;

-- Exclusive end of a calendar period.
CREATE FUNCTION "femme_partial_date_end"(d date, p "DatePrecision") RETURNS date
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE p WHEN 'DAY' THEN d + 1 WHEN 'MONTH' THEN (d + interval '1 month')::date WHEN 'YEAR' THEN (d + interval '1 year')::date END
$$;

-- True only for a certain reversal: the start period begins at or after the end period ends.
CREATE FUNCTION "femme_partial_dates_reversed"(sd date, sp "DatePrecision", ed date, ep "DatePrecision") RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT sd IS NOT NULL AND ed IS NOT NULL AND sd >= "femme_partial_date_end"(ed, ep)
$$;

CREATE FUNCTION "femme_normalized_text"(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(regexp_replace(btrim(t), '\s+', ' ', 'g'))
$$;

-- The reason code of the current revision context (NULL when none).
CREATE FUNCTION "femme_revision_reason"() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('femme.revision_context', true), '')::jsonb ->> 'reasonCode'
$$;
CREATE FUNCTION "femme_revision_actor_kind"() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('femme.revision_context', true), '')::jsonb ->> 'actorKind'
$$;


-- ---------------------------------------------------------------------------
-- Constraints per section (plan §3.3–3.8)
-- Numeric limits are the plan's own (menarche 8–25, plurality >= 1) or technical
-- data-integrity bounds with no clinical meaning (plan amendment 4): gestation
-- weeks >= 1, onset age >= 0, sleep 0–24 h in half-hour steps (a duration
-- within one day), and field-specific text lengths in characters. Over-length
-- text is refused, never truncated.
-- ---------------------------------------------------------------------------
ALTER TABLE "ReproductiveHistory"
  ADD CONSTRAINT "ReproductiveHistory_menarche_age" CHECK ("menarcheAgeYears" IS NULL OR "menarcheAgeYears" BETWEEN 8 AND 25),
  ADD CONSTRAINT "ReproductiveHistory_menarche_one_form" CHECK (NOT ("menarcheAgeYears" IS NOT NULL AND "menarchePrecision" IS NOT NULL)),
  ADD CONSTRAINT "ReproductiveHistory_menarche_date" CHECK ("femme_partial_date_valid"("menarcheOn", "menarchePrecision"));

ALTER TABLE "Pregnancy"
  ADD CONSTRAINT "Pregnancy_started_date" CHECK ("femme_partial_date_valid"("startedOn", "startedPrecision")),
  ADD CONSTRAINT "Pregnancy_ended_date" CHECK ("femme_partial_date_valid"("endedOn", "endedPrecision")),
  ADD CONSTRAINT "Pregnancy_order" CHECK (NOT "femme_partial_dates_reversed"("startedOn", "startedPrecision", "endedOn", "endedPrecision")),
  ADD CONSTRAINT "Pregnancy_ongoing_has_no_end" CHECK ("status" <> 'ONGOING' OR ("endedOn" IS NULL AND "endedPrecision" IS NULL AND "outcome" IS NULL AND "deliveryMode" IS NULL AND "gestationWeeksAtEnd" IS NULL)),
  ADD CONSTRAINT "Pregnancy_outcome_basis" CHECK (("outcome" IS NULL) = ("outcomeBasis" IS NULL)),
  ADD CONSTRAINT "Pregnancy_basis_stated_in_m15" CHECK ("outcomeBasis" IS NULL OR "outcomeBasis" = 'STATED'),
  ADD CONSTRAINT "Pregnancy_derived_values" CHECK ("outcomeBasis" IS DISTINCT FROM 'DERIVED' OR "outcome" NOT IN ('UNDISCLOSED', 'OTHER')),
  ADD CONSTRAINT "Pregnancy_other_detail" CHECK (("outcome" = 'OTHER') = ("outcomeDetail" IS NOT NULL)),
  ADD CONSTRAINT "Pregnancy_other_detail_length" CHECK ("outcomeDetail" IS NULL OR char_length("outcomeDetail") BETWEEN 1 AND 200),
  ADD CONSTRAINT "Pregnancy_mixed_plurality" CHECK ("outcome" IS DISTINCT FROM 'MIXED' OR ("plurality" IS NOT NULL AND "plurality" >= 2)),
  ADD CONSTRAINT "Pregnancy_plurality" CHECK ("plurality" IS NULL OR "plurality" >= 1),
  ADD CONSTRAINT "Pregnancy_delivery_mode" CHECK ("deliveryMode" IS NULL OR "outcome" IN ('LIVE_BIRTH', 'STILLBIRTH')),
  ADD CONSTRAINT "Pregnancy_weeks" CHECK ("gestationWeeksAtEnd" IS NULL OR "gestationWeeksAtEnd" >= 1);
CREATE UNIQUE INDEX "Pregnancy_one_ongoing" ON "Pregnancy"("userId") WHERE "status" = 'ONGOING';

ALTER TABLE "ContraceptionPeriod"
  ADD CONSTRAINT "ContraceptionPeriod_started_date" CHECK ("femme_partial_date_valid"("startedOn", "startedPrecision")),
  ADD CONSTRAINT "ContraceptionPeriod_ended_date" CHECK ("femme_partial_date_valid"("endedOn", "endedPrecision")),
  ADD CONSTRAINT "ContraceptionPeriod_current_has_no_end" CHECK (NOT "isCurrent" OR ("endedOn" IS NULL AND "endedPrecision" IS NULL)),
  ADD CONSTRAINT "ContraceptionPeriod_ended_has_end" CHECK ("isCurrent" OR "endedPrecision" IS NOT NULL),
  ADD CONSTRAINT "ContraceptionPeriod_order" CHECK (NOT "femme_partial_dates_reversed"("startedOn", "startedPrecision", "endedOn", "endedPrecision")),
  ADD CONSTRAINT "ContraceptionPeriod_other_detail" CHECK ("method" <> 'OTHER' OR "methodDetail" IS NOT NULL),
  ADD CONSTRAINT "ContraceptionPeriod_detail_length" CHECK ("methodDetail" IS NULL OR char_length("methodDetail") BETWEEN 1 AND 200);
CREATE UNIQUE INDEX "ContraceptionPeriod_one_current_per_method" ON "ContraceptionPeriod"("userId", "method") WHERE "isCurrent" AND "method" <> 'OTHER';

ALTER TABLE "Allergy"
  ADD CONSTRAINT "Allergy_substance" CHECK (char_length(btrim("substance")) BETWEEN 1 AND 200),
  ADD CONSTRAINT "Allergy_text_lengths" CHECK ((char_length("reaction") <= 500 OR "reaction" IS NULL) AND (char_length("assessmentNote") <= 500 OR "assessmentNote" IS NULL) AND (char_length("code") <= 64 OR "code" IS NULL)),
  ADD CONSTRAINT "Allergy_refuted_has_no_status" CHECK (("assessment" = 'REFUTED') = ("clinicalStatus" IS NULL)),
  ADD CONSTRAINT "Allergy_assessment_fields" CHECK (
    ("assessment" IS NULL AND "assessedOn" IS NULL AND "assessedPrecision" IS NULL AND "assessmentReportedBy" IS NULL AND "assessmentNote" IS NULL)
    OR ("assessment" IS NOT NULL AND "assessedPrecision" IS NOT NULL AND "assessmentReportedBy" IS NOT NULL)),
  ADD CONSTRAINT "Allergy_assessed_date" CHECK ("femme_partial_date_valid"("assessedOn", "assessedPrecision")),
  ADD CONSTRAINT "Allergy_onset_date" CHECK ("femme_partial_date_valid"("onsetOn", "onsetPrecision"));
CREATE UNIQUE INDEX "Allergy_one_active_per_substance" ON "Allergy"("userId", "substanceNormalized") WHERE "clinicalStatus" = 'ACTIVE';

ALTER TABLE "FamilyHistoryEntry"
  ADD CONSTRAINT "FamilyHistoryEntry_condition" CHECK (char_length(btrim("conditionText")) BETWEEN 1 AND 200),
  ADD CONSTRAINT "FamilyHistoryEntry_onset_age" CHECK ("onsetAgeYears" IS NULL OR "onsetAgeYears" >= 0),
  ADD CONSTRAINT "FamilyHistoryEntry_text_lengths" CHECK ((char_length("relativeDetail") BETWEEN 1 AND 100 OR "relativeDetail" IS NULL) AND (char_length("notes") <= 500 OR "notes" IS NULL) AND (char_length("conditionCode") <= 64 OR "conditionCode" IS NULL)),
  ADD CONSTRAINT "FamilyHistoryEntry_other_detail" CHECK ("relative" <> 'OTHER' OR "relativeDetail" IS NOT NULL);

ALTER TABLE "LifestyleProfile"
  ADD CONSTRAINT "LifestyleProfile_sleep" CHECK ("typicalSleepHours" IS NULL OR ("typicalSleepHours" BETWEEN 0 AND 24 AND ("typicalSleepHours" * 2) = trunc("typicalSleepHours" * 2))),
  ADD CONSTRAINT "LifestyleProfile_text_lengths" CHECK ((char_length("dietDetail") <= 200 OR "dietDetail" IS NULL) AND (char_length("occupationNote") <= 300 OR "occupationNote" IS NULL));

ALTER TABLE "HealthGoal"
  ADD CONSTRAINT "HealthGoal_catalogue_v1" CHECK ("goalKey" IN ('UNDERSTAND_MY_CYCLE', 'TRACK_SYMPTOMS', 'ORGANISE_RECORDS', 'PREPARE_FOR_APPOINTMENTS', 'MEDICATION_ROUTINE', 'PLAN_PREGNANCY', 'NOTICE_SLEEP', 'STAY_ACTIVE', 'OTHER')),
  ADD CONSTRAINT "HealthGoal_custom_text" CHECK (("goalKey" = 'OTHER') = ("customText" IS NOT NULL)),
  ADD CONSTRAINT "HealthGoal_custom_text_length" CHECK ("customText" IS NULL OR char_length(btrim("customText")) BETWEEN 1 AND 200),
  ADD CONSTRAINT "HealthGoal_timestamps" CHECK (
    ("status" = 'ACTIVE' AND "achievedAt" IS NULL AND "archivedAt" IS NULL)
    OR ("status" = 'ACHIEVED' AND "achievedAt" IS NOT NULL AND "archivedAt" IS NULL)
    OR ("status" = 'ARCHIVED' AND "archivedAt" IS NOT NULL));
CREATE UNIQUE INDEX "HealthGoal_one_active_per_key" ON "HealthGoal"("userId", "goalKey") WHERE "status" = 'ACTIVE' AND "goalKey" <> 'OTHER';
CREATE UNIQUE INDEX "HealthGoal_one_active_per_text" ON "HealthGoal"("userId", "customTextNormalized") WHERE "status" = 'ACTIVE' AND "goalKey" = 'OTHER';

ALTER TABLE "ProfileSectionAssertion"
  ADD CONSTRAINT "ProfileSectionAssertion_applicability" CHECK ("kind" <> 'NONE_KNOWN' OR "section" NOT IN ('REPRODUCTIVE_HISTORY', 'LIFESTYLE')),
  ADD CONSTRAINT "ProfileSectionAssertion_superseded" CHECK (("supersededAt" IS NULL) = ("supersededReason" IS NULL));
CREATE UNIQUE INDEX "ProfileSectionAssertion_one_active" ON "ProfileSectionAssertion"("userId", "section") WHERE "supersededAt" IS NULL;

ALTER TABLE "ReproductiveHistory" ADD CONSTRAINT "ReproductiveHistory_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "ReproductiveHistory_provenance_guard" BEFORE INSERT OR UPDATE ON "ReproductiveHistory" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "Pregnancy" ADD CONSTRAINT "Pregnancy_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "Pregnancy_provenance_guard" BEFORE INSERT OR UPDATE ON "Pregnancy" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "ContraceptionPeriod" ADD CONSTRAINT "ContraceptionPeriod_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "ContraceptionPeriod_provenance_guard" BEFORE INSERT OR UPDATE ON "ContraceptionPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "Allergy" ADD CONSTRAINT "Allergy_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "Allergy_provenance_guard" BEFORE INSERT OR UPDATE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "FamilyHistoryEntry" ADD CONSTRAINT "FamilyHistoryEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "FamilyHistoryEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "FamilyHistoryEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "LifestyleProfile" ADD CONSTRAINT "LifestyleProfile_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "LifestyleProfile_provenance_guard" BEFORE INSERT OR UPDATE ON "LifestyleProfile" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "HealthGoal" ADD CONSTRAINT "HealthGoal_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "HealthGoal_provenance_guard" BEFORE INSERT OR UPDATE ON "HealthGoal" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
ALTER TABLE "ProfileSectionAssertion" ADD CONSTRAINT "ProfileSectionAssertion_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "ProfileSectionAssertion_provenance_guard" BEFORE INSERT OR UPDATE ON "ProfileSectionAssertion" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "ReproductiveHistory_revision_capture" BEFORE UPDATE ON "ReproductiveHistory" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "ReproductiveHistory_revision_cleanup" AFTER DELETE ON "ReproductiveHistory" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "Pregnancy_revision_capture" BEFORE UPDATE ON "Pregnancy" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "Pregnancy_revision_cleanup" AFTER DELETE ON "Pregnancy" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "ContraceptionPeriod_revision_capture" BEFORE UPDATE ON "ContraceptionPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "ContraceptionPeriod_revision_cleanup" AFTER DELETE ON "ContraceptionPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "Allergy_revision_capture" BEFORE UPDATE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "Allergy_revision_cleanup" AFTER DELETE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "FamilyHistoryEntry_revision_capture" BEFORE UPDATE ON "FamilyHistoryEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "FamilyHistoryEntry_revision_cleanup" AFTER DELETE ON "FamilyHistoryEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "LifestyleProfile_revision_capture" BEFORE UPDATE ON "LifestyleProfile" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "LifestyleProfile_revision_cleanup" AFTER DELETE ON "LifestyleProfile" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "HealthGoal_revision_capture" BEFORE UPDATE ON "HealthGoal" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "HealthGoal_revision_cleanup" AFTER DELETE ON "HealthGoal" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

-- ---------------------------------------------------------------------------
-- Section rules that need the previous row or the revision context
-- ---------------------------------------------------------------------------
CREATE FUNCTION "femme_text_normalize"() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'Allergy' THEN
    NEW."substanceNormalized" := "femme_normalized_text"(NEW."substance");
  ELSIF TG_TABLE_NAME = 'HealthGoal' THEN
    NEW."customTextNormalized" := CASE WHEN NEW."customText" IS NULL THEN NULL ELSE "femme_normalized_text"(NEW."customText") END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Allergy_normalize" BEFORE INSERT OR UPDATE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_text_normalize"();
CREATE TRIGGER "HealthGoal_normalize" BEFORE INSERT OR UPDATE ON "HealthGoal" FOR EACH ROW EXECUTE FUNCTION "femme_text_normalize"();

CREATE FUNCTION "femme_pregnancy_guard"() RETURNS trigger AS $$
DECLARE
  reason text := "femme_revision_reason"();
BEGIN
  IF OLD."status" = 'ENDED' AND NEW."status" = 'ONGOING' AND reason IS DISTINCT FROM 'USER_CORRECTION' THEN
    RAISE EXCEPTION 'An ended pregnancy can be reopened only as a correction' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."outcome" IS NOT NULL AND NEW."outcome" IS DISTINCT FROM OLD."outcome" AND reason IS DISTINCT FROM 'USER_CORRECTION' THEN
    RAISE EXCEPTION 'A recorded pregnancy outcome can be changed only as a correction' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Pregnancy_guard" BEFORE UPDATE ON "Pregnancy" FOR EACH ROW EXECUTE FUNCTION "femme_pregnancy_guard"();

CREATE FUNCTION "femme_contraception_guard"() RETURNS trigger AS $$
BEGIN
  IF NOT OLD."isCurrent" AND NEW."isCurrent" AND "femme_revision_reason"() IS DISTINCT FROM 'USER_CORRECTION' THEN
    RAISE EXCEPTION 'An ended contraception period can be reopened only as a correction; record a new period instead' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ContraceptionPeriod_guard" BEFORE UPDATE ON "ContraceptionPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_contraception_guard"();

CREATE FUNCTION "femme_allergy_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."assessment" IS NOT NULL THEN
      RAISE EXCEPTION 'An allergy assessment is recorded only by an assessment action' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."assertion" IS DISTINCT FROM OLD."assertion" THEN
    RAISE EXCEPTION 'The original allergy assertion is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."assessment" IS NOT NULL AND NEW."assessment" IS NULL THEN
    RAISE EXCEPTION 'An allergy assessment cannot be removed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."assessment" IS NOT NULL AND NEW."assessment" IS DISTINCT FROM OLD."assessment"
     AND NEW."assessedOn" IS NOT DISTINCT FROM OLD."assessedOn" AND NEW."assessedPrecision" IS NOT DISTINCT FROM OLD."assessedPrecision" THEN
    RAISE EXCEPTION 'A re-assessment needs its own assessment date' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."assessment", NEW."assessedOn", NEW."assessedPrecision", NEW."assessmentReportedBy")
       IS DISTINCT FROM (OLD."assessment", OLD."assessedOn", OLD."assessedPrecision", OLD."assessmentReportedBy")
     AND "femme_revision_reason"() IS DISTINCT FROM 'ASSESSMENT_RECORDED' THEN
    RAISE EXCEPTION 'An allergy assessment is recorded only by an assessment action' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."assessmentReportedBy" = 'CLINICIAN' AND OLD."assessmentReportedBy" IS DISTINCT FROM 'CLINICIAN'
     AND "femme_revision_actor_kind"() = 'PATIENT' THEN
    RAISE EXCEPTION 'A patient cannot record a clinician assessment' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Allergy_guard" BEFORE INSERT OR UPDATE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_allergy_guard"();

-- Goal lifecycle: key immutable; allowed transitions; transition times set here.
CREATE FUNCTION "femme_goal_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'ACTIVE' OR NEW."achievedAt" IS NOT NULL OR NEW."archivedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A goal starts active' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."goalKey" IS DISTINCT FROM OLD."goalKey" THEN
    RAISE EXCEPTION 'A goal key is immutable; create a new goal instead' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF (OLD."status", NEW."status") NOT IN (('ACTIVE', 'ACHIEVED'), ('ACTIVE', 'ARCHIVED'), ('ACHIEVED', 'ARCHIVED'), ('ACHIEVED', 'ACTIVE'), ('ARCHIVED', 'ACTIVE')) THEN
      RAISE EXCEPTION 'Goal transition % -> % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
    END IF;
    CASE NEW."status"
      WHEN 'ACHIEVED' THEN NEW."achievedAt" := now(); NEW."archivedAt" := NULL;
      WHEN 'ARCHIVED' THEN NEW."archivedAt" := now(); -- achievedAt kept when archiving an achieved goal
      WHEN 'ACTIVE' THEN NEW."achievedAt" := NULL; NEW."archivedAt" := NULL;
    END CASE;
  ELSIF NEW."achievedAt" IS DISTINCT FROM OLD."achievedAt" OR NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt" THEN
    RAISE EXCEPTION 'Goal transition times are set by the database' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "HealthGoal_guard" BEFORE INSERT OR UPDATE ON "HealthGoal" FOR EACH ROW EXECUTE FUNCTION "femme_goal_guard"();

-- ---------------------------------------------------------------------------
-- Section assertions (plan §3.8): append-only, superseded once, never inferred
-- ---------------------------------------------------------------------------
CREATE FUNCTION "femme_section_lock"(user_id text, target_section text) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(user_id || ':' || target_section, 0))
$$;

-- Does the section hold an entry that contradicts "none known"?
CREATE FUNCTION "femme_section_has_contradicting_entry"(user_id text, target_section "ProfileSection") RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE target_section
    WHEN 'ALLERGIES' THEN EXISTS (SELECT 1 FROM "Allergy" WHERE "userId" = user_id AND "clinicalStatus" = 'ACTIVE')
    WHEN 'PREGNANCIES' THEN EXISTS (SELECT 1 FROM "Pregnancy" WHERE "userId" = user_id)
    WHEN 'CONTRACEPTION' THEN EXISTS (SELECT 1 FROM "ContraceptionPeriod" WHERE "userId" = user_id)
    WHEN 'FAMILY_HISTORY' THEN EXISTS (SELECT 1 FROM "FamilyHistoryEntry" WHERE "userId" = user_id)
    WHEN 'MEDICAL_HISTORY' THEN EXISTS (SELECT 1 FROM "MedicalCondition" WHERE "userId" = user_id)
                             OR EXISTS (SELECT 1 FROM "HealthEvent" WHERE "userId" = user_id AND "type" IN ('PROCEDURE', 'TREATMENT'))
    ELSE false
  END
$$;

CREATE FUNCTION "femme_section_assertion_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."supersededAt" IS NOT NULL OR NEW."supersededReason" IS NOT NULL THEN
      RAISE EXCEPTION 'A new assertion is active' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM "femme_section_lock"(NEW."userId", NEW."section"::text);
    IF NEW."kind" = 'NONE_KNOWN' AND "femme_section_has_contradicting_entry"(NEW."userId", NEW."section") THEN
      RAISE EXCEPTION 'A "none known" assertion contradicts existing entries' USING ERRCODE = 'check_violation';
    END IF;
    -- A new assertion replaces the previous active one (kept, superseded).
    UPDATE "ProfileSectionAssertion" SET "supersededAt" = now(), "supersededReason" = 'REPLACED'
    WHERE "userId" = NEW."userId" AND "section" = NEW."section" AND "supersededAt" IS NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD; -- account deletion cascade
    END IF;
    RAISE EXCEPTION 'Section assertions are append-only' USING ERRCODE = 'check_violation';
  END IF;

  IF (NEW."id", NEW."userId", NEW."section", NEW."kind", NEW."assertedAt", NEW."source", NEW."verification", NEW."inputChannel")
       IS DISTINCT FROM (OLD."id", OLD."userId", OLD."section", OLD."kind", OLD."assertedAt", OLD."source", OLD."verification", OLD."inputChannel")
     OR OLD."supersededAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Section assertions are append-only' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ProfileSectionAssertion_guard" BEFORE INSERT OR UPDATE OR DELETE ON "ProfileSectionAssertion" FOR EACH ROW EXECUTE FUNCTION "femme_section_assertion_guard"();

-- An entry that contradicts an active assertion supersedes it in the same transaction
-- (PREFER_NOT_TO_SAY: any entry; NONE_KNOWN: a contradicting entry). TG_ARGV[0] = section.
CREATE FUNCTION "femme_section_entry_recorded"() RETURNS trigger AS $$
DECLARE
  target_section text := TG_ARGV[0];
  row_json jsonb := to_jsonb(NEW);
  any_entry boolean;
  contradicts boolean;
BEGIN
  IF target_section = 'LIFESTYLE' THEN
    any_entry := (row_json - ARRAY['id','userId','source','verification','inputChannel','revision','lastCorrectedAt','revisionBaselineLegacy','createdAt','updatedAt'])
                 <> '{}'::jsonb AND EXISTS (SELECT 1 FROM jsonb_each(row_json - ARRAY['id','userId','source','verification','inputChannel','revision','lastCorrectedAt','revisionBaselineLegacy','createdAt','updatedAt']) e WHERE e.value <> 'null'::jsonb);
    contradicts := false;
  ELSIF target_section = 'REPRODUCTIVE_HISTORY' THEN
    any_entry := row_json ->> 'menarcheAgeYears' IS NOT NULL OR row_json ->> 'menarchePrecision' IS NOT NULL;
    contradicts := false;
  ELSIF target_section = 'ALLERGIES' THEN
    any_entry := true;
    contradicts := row_json ->> 'clinicalStatus' = 'ACTIVE';
  ELSIF target_section = 'MEDICAL_HISTORY' AND TG_TABLE_NAME = 'HealthEvent' THEN
    any_entry := row_json ->> 'type' IN ('PROCEDURE', 'TREATMENT');
    contradicts := any_entry;
  ELSE
    any_entry := true;
    contradicts := true;
  END IF;

  IF NOT any_entry THEN
    RETURN NULL;
  END IF;

  PERFORM "femme_section_lock"(NEW."userId", target_section);
  UPDATE "ProfileSectionAssertion" SET "supersededAt" = now(), "supersededReason" = 'ENTRY_ADDED'
  WHERE "userId" = NEW."userId" AND "section" = target_section::"ProfileSection" AND "supersededAt" IS NULL
    AND ("kind" = 'PREFER_NOT_TO_SAY' OR ("kind" = 'NONE_KNOWN' AND contradicts));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Allergy_section_entry" AFTER INSERT OR UPDATE ON "Allergy" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('ALLERGIES');
CREATE TRIGGER "Pregnancy_section_entry" AFTER INSERT OR UPDATE ON "Pregnancy" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('PREGNANCIES');
CREATE TRIGGER "ContraceptionPeriod_section_entry" AFTER INSERT OR UPDATE ON "ContraceptionPeriod" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('CONTRACEPTION');
CREATE TRIGGER "FamilyHistoryEntry_section_entry" AFTER INSERT OR UPDATE ON "FamilyHistoryEntry" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('FAMILY_HISTORY');
CREATE TRIGGER "ReproductiveHistory_section_entry" AFTER INSERT OR UPDATE ON "ReproductiveHistory" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('REPRODUCTIVE_HISTORY');
CREATE TRIGGER "LifestyleProfile_section_entry" AFTER INSERT OR UPDATE ON "LifestyleProfile" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('LIFESTYLE');
CREATE TRIGGER "MedicalCondition_section_entry" AFTER INSERT ON "MedicalCondition" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('MEDICAL_HISTORY');
CREATE TRIGGER "HealthEvent_section_entry" AFTER INSERT OR UPDATE OF "type" ON "HealthEvent" FOR EACH ROW EXECUTE FUNCTION "femme_section_entry_recorded"('MEDICAL_HISTORY');


COMMIT;
