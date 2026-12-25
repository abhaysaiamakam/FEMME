-- M2.3 stage C (HDF-030, REP-026): the vocabulary reading of an entry's text, and the fertility indicator.
-- Additive: one enum, five nullable-or-defaulted columns on "SymptomEntry" and on "MedicalCondition", two nullable columns on
-- "ReproductiveObservation". The name she entered is never changed.
-- Backfill (D8): every existing entry is LEGACY_UNCHECKED, and only an exact whole-name match to a term or synonym of the
-- vocabulary (case, spacing and Unicode form ignored, a spelling claimed by two terms excluded) becomes MAPPED, as
-- matchWholeText does in the code. Nothing is guessed. It is a schema change, not an edit of her record: revision capture is
-- disabled inside the migration (no revision, no staleness), as in M1.5. The rows below are generated from the vocabularies
-- (symptom v1, condition-module v1) and a test keeps them identical to the registry.

BEGIN;

CREATE TYPE "TermMapping" AS ENUM ('MAPPED', 'UNMAPPED', 'LEGACY_UNCHECKED');

ALTER TABLE "SymptomEntry" ADD COLUMN "termVocabulary" VARCHAR(64), ADD COLUMN "termCode" VARCHAR(64), ADD COLUMN "termDisplay" VARCHAR(200), ADD COLUMN "termVersion" INTEGER,
  ADD COLUMN "termMapping" "TermMapping" NOT NULL DEFAULT 'LEGACY_UNCHECKED';

ALTER TABLE "MedicalCondition" ADD COLUMN "termVocabulary" VARCHAR(64), ADD COLUMN "termCode" VARCHAR(64), ADD COLUMN "termDisplay" VARCHAR(200), ADD COLUMN "termVersion" INTEGER,
  ADD COLUMN "termMapping" "TermMapping" NOT NULL DEFAULT 'LEGACY_UNCHECKED';

ALTER TABLE "ReproductiveObservation" ADD COLUMN "indicatorCode" VARCHAR(64), ADD COLUMN "indicatorVersion" INTEGER;

CREATE TEMP TABLE "_term_spelling" ("vocabulary" text NOT NULL, "spelling" text NOT NULL, "code" text NOT NULL, "display" text NOT NULL, "version" integer NOT NULL, PRIMARY KEY ("vocabulary", "spelling")) ON COMMIT DROP;
INSERT INTO "_term_spelling" ("vocabulary", "spelling", "code", "display", "version") VALUES
  ('symptom', 'cramps', 'CRAMPS', 'Cramps', 1),
  ('symptom', 'cramp', 'CRAMPS', 'Cramps', 1),
  ('symptom', 'period cramps', 'CRAMPS', 'Cramps', 1),
  ('symptom', 'menstrual cramps', 'CRAMPS', 'Cramps', 1),
  ('symptom', 'pelvic pain', 'PELVIC_PAIN', 'Pelvic pain', 1),
  ('symptom', 'pelvic ache', 'PELVIC_PAIN', 'Pelvic pain', 1),
  ('symptom', 'headache', 'HEADACHE', 'Headache', 1),
  ('symptom', 'headaches', 'HEADACHE', 'Headache', 1),
  ('symptom', 'head ache', 'HEADACHE', 'Headache', 1),
  ('symptom', 'nausea', 'NAUSEA', 'Nausea', 1),
  ('symptom', 'feeling sick', 'NAUSEA', 'Nausea', 1),
  ('symptom', 'sensitivity to light', 'LIGHT_SENSITIVITY', 'Sensitivity to light', 1),
  ('symptom', 'light sensitivity', 'LIGHT_SENSITIVITY', 'Sensitivity to light', 1),
  ('symptom', 'photophobia', 'LIGHT_SENSITIVITY', 'Sensitivity to light', 1),
  ('symptom', 'sensitivity to sound', 'SOUND_SENSITIVITY', 'Sensitivity to sound', 1),
  ('symptom', 'sound sensitivity', 'SOUND_SENSITIVITY', 'Sensitivity to sound', 1),
  ('symptom', 'noise sensitivity', 'SOUND_SENSITIVITY', 'Sensitivity to sound', 1),
  ('symptom', 'bloating', 'BLOATING', 'Bloating', 1),
  ('symptom', 'fatigue', 'FATIGUE', 'Fatigue', 1),
  ('symptom', 'tiredness', 'FATIGUE', 'Fatigue', 1),
  ('symptom', 'tired', 'FATIGUE', 'Fatigue', 1),
  ('symptom', 'low energy', 'LOW_ENERGY', 'Low energy', 1),
  ('symptom', 'low mood', 'LOW_MOOD', 'Low mood', 1),
  ('symptom', 'feeling low', 'LOW_MOOD', 'Low mood', 1),
  ('symptom', 'irritability', 'IRRITABILITY', 'Irritability', 1),
  ('symptom', 'irritable', 'IRRITABILITY', 'Irritability', 1),
  ('symptom', 'anxiety', 'ANXIETY', 'Anxiety', 1),
  ('symptom', 'anxious', 'ANXIETY', 'Anxiety', 1),
  ('symptom', 'hot flushes', 'HOT_FLUSHES', 'Hot flushes', 1),
  ('symptom', 'hot flashes', 'HOT_FLUSHES', 'Hot flushes', 1),
  ('symptom', 'hot flush', 'HOT_FLUSHES', 'Hot flushes', 1),
  ('symptom', 'hot flash', 'HOT_FLUSHES', 'Hot flushes', 1),
  ('symptom', 'night sweats', 'NIGHT_SWEATS', 'Night sweats', 1),
  ('symptom', 'disturbed sleep', 'SLEEP_DISTURBANCE', 'Disturbed sleep', 1),
  ('symptom', 'poor sleep', 'SLEEP_DISTURBANCE', 'Disturbed sleep', 1),
  ('symptom', 'trouble sleeping', 'SLEEP_DISTURBANCE', 'Disturbed sleep', 1),
  ('symptom', 'acne', 'ACNE', 'Acne', 1),
  ('symptom', 'breakout', 'ACNE', 'Acne', 1),
  ('symptom', 'breakouts', 'ACNE', 'Acne', 1),
  ('symptom', 'hair loss', 'HAIR_LOSS', 'Hair loss', 1),
  ('symptom', 'unwanted hair growth', 'HAIR_GROWTH', 'Unwanted hair growth', 1),
  ('symptom', 'excess hair growth', 'HAIR_GROWTH', 'Unwanted hair growth', 1),
  ('symptom', 'change in weight', 'WEIGHT_CHANGE', 'Change in weight', 1),
  ('symptom', 'breast tenderness', 'BREAST_TENDERNESS', 'Breast tenderness', 1),
  ('symptom', 'sore breasts', 'BREAST_TENDERNESS', 'Breast tenderness', 1),
  ('symptom', 'digestive upset', 'DIGESTIVE_UPSET', 'Digestive upset', 1),
  ('symptom', 'stomach upset', 'DIGESTIVE_UPSET', 'Digestive upset', 1),
  ('symptom', 'urinary symptoms', 'URINARY_SYMPTOMS', 'Urinary symptoms', 1),
  ('symptom', 'vaginal dryness', 'VAGINAL_DRYNESS', 'Vaginal dryness', 1),
  ('symptom', 'spotting', 'SPOTTING', 'Spotting', 1),
  ('symptom', 'heavy bleeding', 'HEAVY_BLEEDING', 'Heavy bleeding', 1),
  ('symptom', 'heavy period', 'HEAVY_BLEEDING', 'Heavy bleeding', 1),
  ('symptom', 'heavy periods', 'HEAVY_BLEEDING', 'Heavy bleeding', 1),
  ('condition-module', 'pcos', 'PCOS', 'PCOS', 1),
  ('condition-module', 'endometriosis', 'ENDOMETRIOSIS', 'Endometriosis', 1),
  ('condition-module', 'migraine', 'MIGRAINE', 'Migraine', 1),
  ('condition-module', 'migraines', 'MIGRAINE', 'Migraine', 1),
  ('condition-module', 'thyroid condition', 'THYROID_CONDITION', 'Thyroid condition', 1),
  ('condition-module', 'thyroid', 'THYROID_CONDITION', 'Thyroid condition', 1),
  ('condition-module', 'pmdd', 'PMDD', 'PMDD', 1),
  ('condition-module', 'adenomyosis', 'ADENOMYOSIS', 'Adenomyosis', 1),
  ('condition-module', 'perimenopause or menopause', 'PERIMENOPAUSE_MENOPAUSE', 'Perimenopause or menopause', 1),
  ('condition-module', 'perimenopause', 'PERIMENOPAUSE_MENOPAUSE', 'Perimenopause or menopause', 1),
  ('condition-module', 'menopause', 'PERIMENOPAUSE_MENOPAUSE', 'Perimenopause or menopause', 1);

ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture";
ALTER TABLE "MedicalCondition" DISABLE TRIGGER "MedicalCondition_revision_capture";

UPDATE "SymptomEntry" e SET "termVocabulary" = t."vocabulary", "termCode" = t."code", "termDisplay" = t."display", "termVersion" = t."version", "termMapping" = 'MAPPED'
  FROM pg_temp."_term_spelling" t
 WHERE t."vocabulary" = 'symptom' AND length(e."name") <= 200
   AND t."spelling" = lower(regexp_replace(btrim(normalize(e."name", NFKC)), '\s+', ' ', 'g'));

UPDATE "MedicalCondition" e SET "termVocabulary" = t."vocabulary", "termCode" = t."code", "termDisplay" = t."display", "termVersion" = t."version", "termMapping" = 'MAPPED'
  FROM pg_temp."_term_spelling" t
 WHERE t."vocabulary" = 'condition-module' AND length(e."name") <= 200
   AND t."spelling" = lower(regexp_replace(btrim(normalize(e."name", NFKC)), '\s+', ' ', 'g'));

-- deferred constraint triggers queued by the updates run now, so the tables can be altered again
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture";
ALTER TABLE "MedicalCondition" ENABLE TRIGGER "MedicalCondition_revision_capture";

-- A coded term always has all four parts; an entry that is not coded has none of them.
ALTER TABLE "SymptomEntry" ADD CONSTRAINT "SymptomEntry_term_mapping_check" CHECK (
  ("termMapping" = 'MAPPED' AND "termVocabulary" IS NOT NULL AND "termCode" IS NOT NULL AND "termDisplay" IS NOT NULL AND "termVersion" IS NOT NULL)
  OR ("termMapping" <> 'MAPPED' AND "termVocabulary" IS NULL AND "termCode" IS NULL AND "termDisplay" IS NULL AND "termVersion" IS NULL));

ALTER TABLE "MedicalCondition" ADD CONSTRAINT "MedicalCondition_term_mapping_check" CHECK (
  ("termMapping" = 'MAPPED' AND "termVocabulary" IS NOT NULL AND "termCode" IS NOT NULL AND "termDisplay" IS NOT NULL AND "termVersion" IS NOT NULL)
  OR ("termMapping" <> 'MAPPED' AND "termVocabulary" IS NULL AND "termCode" IS NULL AND "termDisplay" IS NULL AND "termVersion" IS NULL));

-- Only a fertility indicator has an indicator, and its code and vocabulary version go together.
ALTER TABLE "ReproductiveObservation" ADD CONSTRAINT "ReproductiveObservation_indicator_check" CHECK (
  ("indicatorCode" IS NULL AND "indicatorVersion" IS NULL)
  OR ("indicatorCode" IS NOT NULL AND "indicatorVersion" IS NOT NULL AND "type" = 'FERTILITY_INDICATOR'));

COMMIT;
