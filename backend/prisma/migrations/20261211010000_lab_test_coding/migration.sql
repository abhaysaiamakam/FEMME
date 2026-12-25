-- M5.5 stage A (ADR-080; HDF-032, DOC-023): the laboratory vocabulary's reading of each result's printed name.
-- Additive: one enum and six columns on "LaboratoryResult"; "testCode" existed and was never set. The printed name is
-- never changed. Backfill (D5): existing results are read once, exactly as `codeLabTest` reads a name; a name in plain
-- printable ASCII of at most 200 characters is mapped, marked ambiguous or marked unmapped; any other stays
-- LEGACY_UNCHECKED and is read when it is next touched. It is a schema change, not an edit of her record: revision
-- capture is disabled inside the migration, as in M2.3. The rows below are generated from the vocabulary (laboratory-test
-- v1) and a test keeps them identical to it.

BEGIN;

CREATE TYPE "LabTestMapping" AS ENUM ('EXACT', 'CHOSEN', 'DECLINED', 'UNMAPPED', 'LEGACY_UNCHECKED');

ALTER TABLE "LaboratoryResult" ADD COLUMN     "testDisplay" VARCHAR(200),
ADD COLUMN     "testLoinc" VARCHAR(16),
ADD COLUMN     "testMapping" "LabTestMapping" NOT NULL DEFAULT 'LEGACY_UNCHECKED',
ADD COLUMN     "testMappingReason" VARCHAR(40),
ADD COLUMN     "testVersion" INTEGER,
ADD COLUMN     "testVocabulary" VARCHAR(64);

CREATE INDEX "LaboratoryResult_userId_testCode_idx" ON "LaboratoryResult"("userId", "testCode");

-- BEGIN LAB SPELLINGS (generated)
CREATE TEMPORARY TABLE "_lab_spelling" ("spelling" TEXT PRIMARY KEY, "code" TEXT NOT NULL, "display" TEXT NOT NULL, "loinc" TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO "_lab_spelling" ("spelling", "code", "display", "loinc") VALUES
  ('17 hydroxyprogesterone', 'HYDROXYPROGESTERONE_17', '17-OH progesterone', '1668-3'),
  ('17 oh progesterone', 'HYDROXYPROGESTERONE_17', '17-OH progesterone', '1668-3'),
  ('17 ohp', 'HYDROXYPROGESTERONE_17', '17-OH progesterone', '1668-3'),
  ('25 hydroxy vitamin d', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('25 oh d', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('25 oh vitamin d', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('a1c', 'HBA1C', 'HbA1c', '4548-4'),
  ('alanine aminotransferase', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('alanine transaminase', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('albumin', 'ALBUMIN', 'Albumin', '1751-7'),
  ('alkaline phosphatase', 'ALP', 'Alkaline phosphatase', '6768-6'),
  ('alp', 'ALP', 'Alkaline phosphatase', '6768-6'),
  ('alt', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('alt sgpt', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('amh', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('amh anti müllerian hormone', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('anti mullerian hormone', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('anti müllerian hormone', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('anti thyroid peroxidase antibodies', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('anti thyroid peroxidase antibody', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('anti tpo', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('anti tpo antibodies', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('anti tpo antibody', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('antimullerian hormone', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('aspartate aminotransferase', 'AST', 'AST (SGOT)', '1920-8'),
  ('aspartate transaminase', 'AST', 'AST (SGOT)', '1920-8'),
  ('ast', 'AST', 'AST (SGOT)', '1920-8'),
  ('ast sgot', 'AST', 'AST (SGOT)', '1920-8'),
  ('b hcg', 'HCG_BETA', 'Beta hCG', '21198-7'),
  ('b12', 'VITAMIN_B12', 'Vitamin B12', '2132-9'),
  ('beta hcg', 'HCG_BETA', 'Beta hCG', '21198-7'),
  ('bhcg', 'HCG_BETA', 'Beta hCG', '21198-7'),
  ('bilirubin total', 'BILIRUBIN_TOTAL', 'Total bilirubin', '1975-2'),
  ('blood sugar fasting', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('blood sugar random', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('blood urea', 'UREA', 'Urea', '3091-6'),
  ('blood urea nitrogen', 'BUN', 'Blood urea nitrogen', '3094-0'),
  ('bun', 'BUN', 'Blood urea nitrogen', '3094-0'),
  ('calcium', 'CALCIUM', 'Calcium', '17861-6'),
  ('calculated ldl', 'LDL_CALCULATED', 'LDL cholesterol (calculated)', '13457-7'),
  ('cholesterol', 'CHOLESTEROL_TOTAL', 'Total cholesterol', '2093-3'),
  ('cholesterol hdl', 'HDL', 'HDL cholesterol', '2085-9'),
  ('cholesterol total', 'CHOLESTEROL_TOTAL', 'Total cholesterol', '2093-3'),
  ('cobalamin', 'VITAMIN_B12', 'Vitamin B12', '2132-9'),
  ('creatinine', 'CREATININE', 'Creatinine', '2160-0'),
  ('cyanocobalamin', 'VITAMIN_B12', 'Vitamin B12', '2132-9'),
  ('dehydroepiandrosterone sulfate', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('dehydroepiandrosterone sulphate', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('dhea s', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('dhea sulfate', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('dhea sulphate', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('dheas', 'DHEA_S', 'DHEA-S', '2191-5'),
  ('direct ldl', 'LDL_DIRECT', 'LDL cholesterol (direct)', '18262-6'),
  ('e2', 'ESTRADIOL', 'Estradiol (E2)', '2243-4'),
  ('estradiol', 'ESTRADIOL', 'Estradiol (E2)', '2243-4'),
  ('estradiol e2', 'ESTRADIOL', 'Estradiol (E2)', '2243-4'),
  ('fasting blood sugar', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('fasting glucose', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('fasting insulin', 'INSULIN_FASTING', 'Fasting insulin', '20448-7'),
  ('fasting plasma glucose', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('fbs', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('ferritin', 'FERRITIN', 'Ferritin', '2276-4'),
  ('folate', 'FOLATE', 'Folate', '2284-8'),
  ('folic acid', 'FOLATE', 'Folate', '2284-8'),
  ('follicle stimulating hormone', 'FSH', 'FSH (follicle stimulating hormone)', '15067-2'),
  ('follitropin', 'FSH', 'FSH (follicle stimulating hormone)', '15067-2'),
  ('fpg', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('free t3', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('free t3 free triiodothyronine', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('free t4', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('free t4 free thyroxine', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('free thyroxine', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('free triiodothyronine', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('fsh', 'FSH', 'FSH (follicle stimulating hormone)', '15067-2'),
  ('fsh follicle stimulating hormone', 'FSH', 'FSH (follicle stimulating hormone)', '15067-2'),
  ('ft3', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('ft4', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('glucose fasting', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('glucose random', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('glycated haemoglobin', 'HBA1C', 'HbA1c', '4548-4'),
  ('glycated hemoglobin', 'HBA1C', 'HbA1c', '4548-4'),
  ('glycosylated haemoglobin', 'HBA1C', 'HbA1c', '4548-4'),
  ('glycosylated hemoglobin', 'HBA1C', 'HbA1c', '4548-4'),
  ('haematocrit', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('haematocrit pcv', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('haemoglobin', 'HAEMOGLOBIN', 'Haemoglobin', '718-7'),
  ('hb', 'HAEMOGLOBIN', 'Haemoglobin', '718-7'),
  ('hb a1c', 'HBA1C', 'HbA1c', '4548-4'),
  ('hba1c', 'HBA1C', 'HbA1c', '4548-4'),
  ('hcg beta', 'HCG_BETA', 'Beta hCG', '21198-7'),
  ('hct', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('hdl', 'HDL', 'HDL cholesterol', '2085-9'),
  ('hdl c', 'HDL', 'HDL cholesterol', '2085-9'),
  ('hdl cholesterol', 'HDL', 'HDL cholesterol', '2085-9'),
  ('hematocrit', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('hemoglobin', 'HAEMOGLOBIN', 'Haemoglobin', '718-7'),
  ('hgb', 'HAEMOGLOBIN', 'Haemoglobin', '718-7'),
  ('insulin fasting', 'INSULIN_FASTING', 'Fasting insulin', '20448-7'),
  ('iron', 'IRON', 'Iron', '2498-4'),
  ('iron saturation', 'TRANSFERRIN_SATURATION', 'Transferrin saturation', '2502-3'),
  ('k', 'POTASSIUM', 'Potassium', '2823-3'),
  ('ldl calculated', 'LDL_CALCULATED', 'LDL cholesterol (calculated)', '13457-7'),
  ('ldl cholesterol calculated', 'LDL_CALCULATED', 'LDL cholesterol (calculated)', '13457-7'),
  ('ldl cholesterol direct', 'LDL_DIRECT', 'LDL cholesterol (direct)', '18262-6'),
  ('ldl direct', 'LDL_DIRECT', 'LDL cholesterol (direct)', '18262-6'),
  ('lh', 'LH', 'LH (luteinising hormone)', '10501-5'),
  ('lh luteinising hormone', 'LH', 'LH (luteinising hormone)', '10501-5'),
  ('luteinising hormone', 'LH', 'LH (luteinising hormone)', '10501-5'),
  ('luteinizing hormone', 'LH', 'LH (luteinising hormone)', '10501-5'),
  ('lutropin', 'LH', 'LH (luteinising hormone)', '10501-5'),
  ('mch', 'MCH', 'MCH', '785-6'),
  ('mchc', 'MCHC', 'MCHC', '786-4'),
  ('mcv', 'MCV', 'MCV', '787-2'),
  ('mean corpuscular haemoglobin', 'MCH', 'MCH', '785-6'),
  ('mean corpuscular haemoglobin concentration', 'MCHC', 'MCHC', '786-4'),
  ('mean corpuscular hemoglobin', 'MCH', 'MCH', '785-6'),
  ('mean corpuscular hemoglobin concentration', 'MCHC', 'MCHC', '786-4'),
  ('mean corpuscular volume', 'MCV', 'MCV', '787-2'),
  ('mullerian inhibiting substance', 'AMH', 'AMH (anti-Müllerian hormone)', '38476-8'),
  ('na', 'SODIUM', 'Sodium', '2951-2'),
  ('oestradiol', 'ESTRADIOL', 'Estradiol (E2)', '2243-4'),
  ('packed cell volume', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('pcv', 'HAEMATOCRIT', 'Haematocrit (PCV)', '4544-3'),
  ('plasma glucose fasting', 'GLUCOSE_FASTING', 'Fasting glucose', '1558-6'),
  ('plasma glucose random', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('platelet count', 'PLATELETS', 'Platelet count', '777-3'),
  ('platelets', 'PLATELETS', 'Platelet count', '777-3'),
  ('plt', 'PLATELETS', 'Platelet count', '777-3'),
  ('potassium', 'POTASSIUM', 'Potassium', '2823-3'),
  ('prl', 'PROLACTIN', 'Prolactin', '2842-3'),
  ('progesterone', 'PROGESTERONE', 'Progesterone', '2839-9'),
  ('prolactin', 'PROLACTIN', 'Prolactin', '2842-3'),
  ('random blood sugar', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('random glucose', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('rbc', 'RBC', 'Red blood cell count', '789-8'),
  ('rbc count', 'RBC', 'Red blood cell count', '789-8'),
  ('rbs', 'GLUCOSE_RANDOM', 'Random glucose', '2345-7'),
  ('red blood cell count', 'RBC', 'Red blood cell count', '789-8'),
  ('red cell count', 'RBC', 'Red blood cell count', '789-8'),
  ('sex hormone binding globulin', 'SHBG', 'SHBG (sex hormone binding globulin)', '13967-5'),
  ('sgot', 'AST', 'AST (SGOT)', '1920-8'),
  ('sgot ast', 'AST', 'AST (SGOT)', '1920-8'),
  ('sgpt', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('sgpt alt', 'ALT', 'ALT (SGPT)', '1742-6'),
  ('shbg', 'SHBG', 'SHBG (sex hormone binding globulin)', '13967-5'),
  ('shbg sex hormone binding globulin', 'SHBG', 'SHBG (sex hormone binding globulin)', '13967-5'),
  ('sodium', 'SODIUM', 'Sodium', '2951-2'),
  ('t3 free', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('t3 total', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('t4 free', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('t4 total', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('testosterone total', 'TESTOSTERONE_TOTAL', 'Total testosterone', '2986-8'),
  ('tg', 'TRIGLYCERIDES', 'Triglycerides', '2571-8'),
  ('thyroid peroxidase antibody', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('thyroid stimulating hormone', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('thyrotropin', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('thyroxine free', 'T4_FREE', 'Free T4 (free thyroxine)', '3024-7'),
  ('thyroxine total', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('tibc', 'TIBC', 'TIBC (total iron binding capacity)', '2500-7'),
  ('tibc total iron binding capacity', 'TIBC', 'TIBC (total iron binding capacity)', '2500-7'),
  ('tlc', 'WBC', 'White blood cell count', '6690-2'),
  ('total bilirubin', 'BILIRUBIN_TOTAL', 'Total bilirubin', '1975-2'),
  ('total calcium', 'CALCIUM', 'Calcium', '17861-6'),
  ('total cholesterol', 'CHOLESTEROL_TOTAL', 'Total cholesterol', '2093-3'),
  ('total iron binding capacity', 'TIBC', 'TIBC (total iron binding capacity)', '2500-7'),
  ('total leucocyte count', 'WBC', 'White blood cell count', '6690-2'),
  ('total leukocyte count', 'WBC', 'White blood cell count', '6690-2'),
  ('total rbc count', 'RBC', 'Red blood cell count', '789-8'),
  ('total t3', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('total t3 total triiodothyronine', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('total t4', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('total t4 total thyroxine', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('total testosterone', 'TESTOSTERONE_TOTAL', 'Total testosterone', '2986-8'),
  ('total thyroxine', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('total triiodothyronine', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('tpo antibodies', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('tpo antibody', 'ANTI_TPO', 'Anti-TPO antibodies', '8099-4'),
  ('transferrin saturation', 'TRANSFERRIN_SATURATION', 'Transferrin saturation', '2502-3'),
  ('triglyceride', 'TRIGLYCERIDES', 'Triglycerides', '2571-8'),
  ('triglycerides', 'TRIGLYCERIDES', 'Triglycerides', '2571-8'),
  ('triiodothyronine free', 'T3_FREE', 'Free T3 (free triiodothyronine)', '3051-0'),
  ('triiodothyronine total', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('tsat', 'TRANSFERRIN_SATURATION', 'Transferrin saturation', '2502-3'),
  ('tsh', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('tsh 3rd generation', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('tsh third generation', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('tsh thyroid stimulating hormone', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('tt3', 'T3_TOTAL', 'Total T3 (total triiodothyronine)', '3053-6'),
  ('tt4', 'T4_TOTAL', 'Total T4 (total thyroxine)', '3026-2'),
  ('ultra sensitive tsh', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('ultrasensitive tsh', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('urate', 'URIC_ACID', 'Uric acid', '3084-1'),
  ('urea', 'UREA', 'Urea', '3091-6'),
  ('urea nitrogen', 'BUN', 'Blood urea nitrogen', '3094-0'),
  ('uric acid', 'URIC_ACID', 'Uric acid', '3084-1'),
  ('us tsh', 'TSH', 'TSH (thyroid stimulating hormone)', '3016-3'),
  ('vitamin b12', 'VITAMIN_B12', 'Vitamin B12', '2132-9'),
  ('vitamin d', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('vitamin d 25 hydroxy', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('vitamin d total', 'VITAMIN_D_25OH', '25-hydroxy vitamin D', '62292-8'),
  ('wbc', 'WBC', 'White blood cell count', '6690-2'),
  ('wbc count', 'WBC', 'White blood cell count', '6690-2'),
  ('white blood cell count', 'WBC', 'White blood cell count', '6690-2');
CREATE TEMPORARY TABLE "_lab_ambiguous" ("spelling" TEXT PRIMARY KEY, "reason" TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO "_lab_ambiguous" ("spelling", "reason") VALUES
  ('blood sugar', 'FASTING_OR_RANDOM_NOT_STATED'),
  ('glucose', 'FASTING_OR_RANDOM_NOT_STATED'),
  ('insulin', 'FASTING_OR_RANDOM_NOT_STATED'),
  ('ldl', 'METHOD_NOT_STATED'),
  ('ldl cholesterol', 'METHOD_NOT_STATED'),
  ('plasma glucose', 'FASTING_OR_RANDOM_NOT_STATED'),
  ('t3', 'FREE_OR_TOTAL_NOT_STATED'),
  ('t4', 'FREE_OR_TOTAL_NOT_STATED'),
  ('testosterone', 'FREE_OR_TOTAL_NOT_STATED'),
  ('thyroxine', 'FREE_OR_TOTAL_NOT_STATED'),
  ('triiodothyronine', 'FREE_OR_TOTAL_NOT_STATED');
-- END LAB SPELLINGS

ALTER TABLE "LaboratoryResult" DISABLE TRIGGER "LaboratoryResult_revision_capture";

-- the spelling, as labSpelling makes it for a name in plain ASCII
CREATE TEMPORARY TABLE "_lab_result_spelling" ON COMMIT DROP AS
  SELECT "id", regexp_replace(btrim(regexp_replace(lower("testName"), '[^a-z0-9+%]+', ' ', 'g')), '^(serum|s) (?=\S)', '') AS "spelling"
    FROM "LaboratoryResult"
   WHERE "testCode" IS NULL AND length("testName") <= 200 AND "testName" ~ '^[ -~]*$';

UPDATE "LaboratoryResult" r SET "testVocabulary" = 'laboratory-test', "testCode" = s."code", "testDisplay" = s."display", "testVersion" = 1, "testLoinc" = s."loinc", "testMapping" = 'EXACT', "testMappingReason" = NULL
  FROM "_lab_result_spelling" x JOIN "_lab_spelling" s ON s."spelling" = x."spelling"
 WHERE r."id" = x."id";

UPDATE "LaboratoryResult" r SET "testMapping" = 'UNMAPPED', "testMappingReason" = a."reason"
  FROM "_lab_result_spelling" x JOIN "_lab_ambiguous" a ON a."spelling" = x."spelling"
 WHERE r."id" = x."id";

UPDATE "LaboratoryResult" r SET "testMapping" = 'UNMAPPED', "testMappingReason" = 'NO_MATCH'
  FROM "_lab_result_spelling" x
 WHERE r."id" = x."id" AND r."testMapping" = 'LEGACY_UNCHECKED';

UPDATE "LaboratoryResult" SET "testMapping" = 'UNMAPPED', "testMappingReason" = 'TOO_LONG'
 WHERE "testCode" IS NULL AND "testMapping" = 'LEGACY_UNCHECKED' AND length("testName") > 200;

ALTER TABLE "LaboratoryResult" ENABLE TRIGGER "LaboratoryResult_revision_capture";

-- a mapped result names its test completely; an unmapped or declined one names none
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_test_coding" CHECK (
  ("testMapping" NOT IN ('EXACT', 'CHOSEN') OR ("testCode" IS NOT NULL AND "testVocabulary" IS NOT NULL AND "testDisplay" IS NOT NULL AND "testVersion" IS NOT NULL AND "testLoinc" IS NOT NULL))
  AND ("testMapping" NOT IN ('UNMAPPED', 'DECLINED') OR ("testCode" IS NULL AND "testVocabulary" IS NULL AND "testLoinc" IS NULL))
);

COMMIT;
