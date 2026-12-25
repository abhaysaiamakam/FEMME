import type { Vocabulary, VocabularyTerm } from './vocabulary.types.js';

/**
 * The laboratory-test vocabulary (M5.5 stage A; HDF-032, DOC-023, DOC-052, DOC-053; ADR-080, DD-022b for laboratories).
 *
 * FEMME-owned and versioned like the M2.3 vocabularies. Each test carries its LOINC code and LOINC's name for it, so
 * that a result can be exchanged later, and the panel it is grouped in. The printed name of a result is never changed:
 * a mapping is stored beside it. **Not clinically reviewed.** The LOINC codes are the widely published codes for these
 * tests, written here by hand; they are to be checked against an official LOINC release before any exchange with another
 * system (TD-115).
 *
 * This material contains content from LOINC (https://loinc.org). LOINC is copyright Regenstrief Institute, Inc. and
 * the Logical Observation Identifiers Names and Codes (LOINC) Committee and is available at no cost under the license
 * at https://loinc.org/license. LOINC® is a registered United States trademark of Regenstrief Institute, Inc.
 */
export type LabPanel = 'THYROID' | 'REPRODUCTIVE_HORMONES' | 'METABOLIC' | 'LIPIDS' | 'IRON' | 'BLOOD_COUNT' | 'LIVER' | 'KIDNEY' | 'VITAMINS';

export const LAB_PANELS: Readonly<Record<LabPanel, string>> = {
  THYROID: 'Thyroid',
  REPRODUCTIVE_HORMONES: 'Reproductive hormones',
  METABOLIC: 'Metabolic',
  LIPIDS: 'Lipids',
  IRON: 'Iron',
  BLOOD_COUNT: 'Blood count',
  LIVER: 'Liver',
  KIDNEY: 'Kidney and electrolytes',
  VITAMINS: 'Vitamins',
};

export interface LabTestTerm extends VocabularyTerm {
  loinc: string;
  loincDisplay: string;
  panel: LabPanel;
}

const test = (code: string, display: string, panel: LabPanel, loinc: string, loincDisplay: string, synonyms: readonly string[]): LabTestTerm => ({
  code, display, synonyms, status: 'ACTIVE', since: 1, loinc, loincDisplay, panel,
});

export const LAB_TEST_TERMS: readonly LabTestTerm[] = [
  // thyroid: free and total are different tests; a name must say which (see AMBIGUOUS_LAB_NAMES)
  test('TSH', 'TSH (thyroid stimulating hormone)', 'THYROID', '3016-3', 'Thyrotropin [Units/volume] in Serum or Plasma', ['tsh', 'thyroid stimulating hormone', 'thyrotropin', 'ultra sensitive tsh', 'ultrasensitive tsh', 'us tsh', 'tsh 3rd generation', 'tsh third generation']),
  test('T4_FREE', 'Free T4 (free thyroxine)', 'THYROID', '3024-7', 'Thyroxine (T4) free [Mass/volume] in Serum or Plasma', ['free t4', 'ft4', 't4 free', 'free thyroxine', 'thyroxine free']),
  test('T4_TOTAL', 'Total T4 (total thyroxine)', 'THYROID', '3026-2', 'Thyroxine (T4) [Mass/volume] in Serum or Plasma', ['total t4', 'tt4', 't4 total', 'total thyroxine', 'thyroxine total']),
  test('T3_FREE', 'Free T3 (free triiodothyronine)', 'THYROID', '3051-0', 'Triiodothyronine (T3) Free [Mass/volume] in Serum or Plasma', ['free t3', 'ft3', 't3 free', 'free triiodothyronine', 'triiodothyronine free']),
  test('T3_TOTAL', 'Total T3 (total triiodothyronine)', 'THYROID', '3053-6', 'Triiodothyronine (T3) [Mass/volume] in Serum or Plasma', ['total t3', 'tt3', 't3 total', 'total triiodothyronine', 'triiodothyronine total']),
  test('ANTI_TPO', 'Anti-TPO antibodies', 'THYROID', '8099-4', 'Thyroperoxidase Ab [Units/volume] in Serum or Plasma', ['anti tpo', 'anti tpo antibodies', 'anti tpo antibody', 'tpo antibodies', 'tpo antibody', 'anti thyroid peroxidase antibody', 'anti thyroid peroxidase antibodies', 'thyroid peroxidase antibody']),
  // reproductive hormones
  test('FSH', 'FSH (follicle stimulating hormone)', 'REPRODUCTIVE_HORMONES', '15067-2', 'Follitropin [Units/volume] in Serum or Plasma', ['fsh', 'follicle stimulating hormone', 'follitropin']),
  test('LH', 'LH (luteinising hormone)', 'REPRODUCTIVE_HORMONES', '10501-5', 'Lutropin [Units/volume] in Serum or Plasma', ['lh', 'luteinising hormone', 'luteinizing hormone', 'lutropin']),
  test('ESTRADIOL', 'Estradiol (E2)', 'REPRODUCTIVE_HORMONES', '2243-4', 'Estradiol (E2) [Mass/volume] in Serum or Plasma', ['estradiol', 'oestradiol', 'e2', 'estradiol e2']),
  test('PROGESTERONE', 'Progesterone', 'REPRODUCTIVE_HORMONES', '2839-9', 'Progesterone [Mass/volume] in Serum or Plasma', ['progesterone']),
  test('PROLACTIN', 'Prolactin', 'REPRODUCTIVE_HORMONES', '2842-3', 'Prolactin [Mass/volume] in Serum or Plasma', ['prolactin', 'prl']),
  test('TESTOSTERONE_TOTAL', 'Total testosterone', 'REPRODUCTIVE_HORMONES', '2986-8', 'Testosterone [Mass/volume] in Serum or Plasma', ['total testosterone', 'testosterone total']),
  test('DHEA_S', 'DHEA-S', 'REPRODUCTIVE_HORMONES', '2191-5', 'Dehydroepiandrosterone sulfate [Mass/volume] in Serum or Plasma', ['dhea s', 'dheas', 'dhea sulphate', 'dhea sulfate', 'dehydroepiandrosterone sulphate', 'dehydroepiandrosterone sulfate']),
  test('SHBG', 'SHBG (sex hormone binding globulin)', 'REPRODUCTIVE_HORMONES', '13967-5', 'Sex hormone binding globulin [Moles/volume] in Serum or Plasma', ['shbg', 'sex hormone binding globulin']),
  test('AMH', 'AMH (anti-Müllerian hormone)', 'REPRODUCTIVE_HORMONES', '38476-8', 'Mullerian inhibiting substance [Mass/volume] in Serum or Plasma', ['amh', 'anti mullerian hormone', 'anti müllerian hormone', 'antimullerian hormone', 'mullerian inhibiting substance']),
  test('HYDROXYPROGESTERONE_17', '17-OH progesterone', 'REPRODUCTIVE_HORMONES', '1668-3', '17-Hydroxyprogesterone [Mass/volume] in Serum or Plasma', ['17 oh progesterone', '17 hydroxyprogesterone', '17 ohp']),
  test('HCG_BETA', 'Beta hCG', 'REPRODUCTIVE_HORMONES', '21198-7', 'Choriogonadotropin.beta subunit [Units/volume] in Serum or Plasma', ['beta hcg', 'b hcg', 'bhcg', 'serum beta hcg', 'hcg beta']),
  // metabolic: fasting and random glucose are different tests
  test('GLUCOSE_FASTING', 'Fasting glucose', 'METABOLIC', '1558-6', 'Fasting glucose [Mass/volume] in Serum or Plasma', ['fasting glucose', 'glucose fasting', 'fasting blood sugar', 'fbs', 'fasting plasma glucose', 'fpg', 'blood sugar fasting', 'plasma glucose fasting']),
  test('GLUCOSE_RANDOM', 'Random glucose', 'METABOLIC', '2345-7', 'Glucose [Mass/volume] in Serum or Plasma', ['random glucose', 'glucose random', 'random blood sugar', 'rbs', 'blood sugar random', 'plasma glucose random']),
  test('HBA1C', 'HbA1c', 'METABOLIC', '4548-4', 'Hemoglobin A1c/Hemoglobin.total in Blood', ['hba1c', 'hb a1c', 'glycated haemoglobin', 'glycated hemoglobin', 'glycosylated haemoglobin', 'glycosylated hemoglobin', 'a1c']),
  test('INSULIN_FASTING', 'Fasting insulin', 'METABOLIC', '20448-7', 'Insulin [Units/volume] in Serum or Plasma', ['fasting insulin', 'insulin fasting']),
  // lipids
  test('CHOLESTEROL_TOTAL', 'Total cholesterol', 'LIPIDS', '2093-3', 'Cholesterol [Mass/volume] in Serum or Plasma', ['total cholesterol', 'cholesterol total', 'cholesterol']),
  test('HDL', 'HDL cholesterol', 'LIPIDS', '2085-9', 'Cholesterol in HDL [Mass/volume] in Serum or Plasma', ['hdl', 'hdl cholesterol', 'cholesterol hdl', 'hdl c']),
  test('LDL_CALCULATED', 'LDL cholesterol (calculated)', 'LIPIDS', '13457-7', 'Cholesterol in LDL [Mass/volume] in Serum or Plasma by calculation', ['ldl calculated', 'ldl cholesterol calculated', 'calculated ldl']),
  test('LDL_DIRECT', 'LDL cholesterol (direct)', 'LIPIDS', '18262-6', 'Cholesterol in LDL [Mass/volume] in Serum or Plasma by Direct assay', ['ldl direct', 'direct ldl', 'ldl cholesterol direct']),
  test('TRIGLYCERIDES', 'Triglycerides', 'LIPIDS', '2571-8', 'Triglyceride [Mass/volume] in Serum or Plasma', ['triglycerides', 'triglyceride', 'tg']),
  // iron
  test('FERRITIN', 'Ferritin', 'IRON', '2276-4', 'Ferritin [Mass/volume] in Serum or Plasma', ['ferritin']),
  test('IRON', 'Iron', 'IRON', '2498-4', 'Iron [Mass/volume] in Serum or Plasma', ['iron', 'serum iron']),
  test('TIBC', 'TIBC (total iron binding capacity)', 'IRON', '2500-7', 'Iron binding capacity [Mass/volume] in Serum or Plasma', ['tibc', 'total iron binding capacity']),
  test('TRANSFERRIN_SATURATION', 'Transferrin saturation', 'IRON', '2502-3', 'Iron saturation [Mass Fraction] in Serum or Plasma', ['transferrin saturation', 'iron saturation', 'tsat']),
  // blood count
  test('HAEMOGLOBIN', 'Haemoglobin', 'BLOOD_COUNT', '718-7', 'Hemoglobin [Mass/volume] in Blood', ['haemoglobin', 'hemoglobin', 'hb', 'hgb']),
  test('HAEMATOCRIT', 'Haematocrit (PCV)', 'BLOOD_COUNT', '4544-3', 'Hematocrit [Volume Fraction] of Blood by Automated count', ['haematocrit', 'hematocrit', 'hct', 'pcv', 'packed cell volume']),
  test('RBC', 'Red blood cell count', 'BLOOD_COUNT', '789-8', 'Erythrocytes [#/volume] in Blood by Automated count', ['rbc', 'rbc count', 'red blood cell count', 'red cell count', 'total rbc count']),
  test('WBC', 'White blood cell count', 'BLOOD_COUNT', '6690-2', 'Leukocytes [#/volume] in Blood by Automated count', ['wbc', 'wbc count', 'white blood cell count', 'total leucocyte count', 'total leukocyte count', 'tlc']),
  test('PLATELETS', 'Platelet count', 'BLOOD_COUNT', '777-3', 'Platelets [#/volume] in Blood by Automated count', ['platelets', 'platelet count', 'plt']),
  test('MCV', 'MCV', 'BLOOD_COUNT', '787-2', 'MCV [Entitic volume] by Automated count', ['mcv', 'mean corpuscular volume']),
  test('MCH', 'MCH', 'BLOOD_COUNT', '785-6', 'MCH [Entitic mass] by Automated count', ['mch', 'mean corpuscular haemoglobin', 'mean corpuscular hemoglobin']),
  test('MCHC', 'MCHC', 'BLOOD_COUNT', '786-4', 'MCHC [Mass/volume] by Automated count', ['mchc', 'mean corpuscular haemoglobin concentration', 'mean corpuscular hemoglobin concentration']),
  // liver
  test('ALT', 'ALT (SGPT)', 'LIVER', '1742-6', 'Alanine aminotransferase [Enzymatic activity/volume] in Serum or Plasma', ['alt', 'sgpt', 'alt sgpt', 'sgpt alt', 'alanine aminotransferase', 'alanine transaminase']),
  test('AST', 'AST (SGOT)', 'LIVER', '1920-8', 'Aspartate aminotransferase [Enzymatic activity/volume] in Serum or Plasma', ['ast', 'sgot', 'ast sgot', 'sgot ast', 'aspartate aminotransferase', 'aspartate transaminase']),
  test('ALP', 'Alkaline phosphatase', 'LIVER', '6768-6', 'Alkaline phosphatase [Enzymatic activity/volume] in Serum or Plasma', ['alp', 'alkaline phosphatase']),
  test('BILIRUBIN_TOTAL', 'Total bilirubin', 'LIVER', '1975-2', 'Bilirubin.total [Mass/volume] in Serum or Plasma', ['total bilirubin', 'bilirubin total']),
  test('ALBUMIN', 'Albumin', 'LIVER', '1751-7', 'Albumin [Mass/volume] in Serum or Plasma', ['albumin', 'serum albumin']),
  // kidney and electrolytes
  test('CREATININE', 'Creatinine', 'KIDNEY', '2160-0', 'Creatinine [Mass/volume] in Serum or Plasma', ['creatinine', 'serum creatinine']),
  test('UREA', 'Urea', 'KIDNEY', '3091-6', 'Urea [Mass/volume] in Serum or Plasma', ['urea', 'blood urea', 'serum urea']),
  test('BUN', 'Blood urea nitrogen', 'KIDNEY', '3094-0', 'Urea nitrogen [Mass/volume] in Serum or Plasma', ['bun', 'blood urea nitrogen', 'urea nitrogen']),
  test('URIC_ACID', 'Uric acid', 'KIDNEY', '3084-1', 'Urate [Mass/volume] in Serum or Plasma', ['uric acid', 'serum uric acid', 'urate']),
  test('SODIUM', 'Sodium', 'KIDNEY', '2951-2', 'Sodium [Moles/volume] in Serum or Plasma', ['sodium', 'serum sodium', 'na']),
  test('POTASSIUM', 'Potassium', 'KIDNEY', '2823-3', 'Potassium [Moles/volume] in Serum or Plasma', ['potassium', 'serum potassium', 'k']),
  test('CALCIUM', 'Calcium', 'KIDNEY', '17861-6', 'Calcium [Mass/volume] in Serum or Plasma', ['calcium', 'serum calcium', 'total calcium']),
  // vitamins
  test('VITAMIN_D_25OH', '25-hydroxy vitamin D', 'VITAMINS', '62292-8', '25-Hydroxyvitamin D2+25-Hydroxyvitamin D3 [Mass/volume] in Serum or Plasma', ['vitamin d', '25 oh vitamin d', '25 hydroxy vitamin d', 'vitamin d 25 hydroxy', 'vitamin d total', '25 oh d']),
  test('VITAMIN_B12', 'Vitamin B12', 'VITAMINS', '2132-9', 'Cobalamin (Vitamin B12) [Mass/volume] in Serum or Plasma', ['vitamin b12', 'b12', 'cobalamin', 'cyanocobalamin']),
  test('FOLATE', 'Folate', 'VITAMINS', '2284-8', 'Folate [Mass/volume] in Serum or Plasma', ['folate', 'folic acid', 'serum folate']),
];

/**
 * Names that say too little to choose (D3): plain "T3" or "T4" do not say free or total, and plain "glucose" or "blood
 * sugar" do not say fasting or random. They are never mapped; she can choose one of the candidates herself.
 */
export const AMBIGUOUS_LAB_NAMES: Readonly<Record<string, { reason: 'FREE_OR_TOTAL_NOT_STATED' | 'FASTING_OR_RANDOM_NOT_STATED' | 'METHOD_NOT_STATED'; candidates: readonly string[] }>> = {
  t3: { reason: 'FREE_OR_TOTAL_NOT_STATED', candidates: ['T3_FREE', 'T3_TOTAL'] },
  t4: { reason: 'FREE_OR_TOTAL_NOT_STATED', candidates: ['T4_FREE', 'T4_TOTAL'] },
  triiodothyronine: { reason: 'FREE_OR_TOTAL_NOT_STATED', candidates: ['T3_FREE', 'T3_TOTAL'] },
  thyroxine: { reason: 'FREE_OR_TOTAL_NOT_STATED', candidates: ['T4_FREE', 'T4_TOTAL'] },
  glucose: { reason: 'FASTING_OR_RANDOM_NOT_STATED', candidates: ['GLUCOSE_FASTING', 'GLUCOSE_RANDOM'] },
  'blood sugar': { reason: 'FASTING_OR_RANDOM_NOT_STATED', candidates: ['GLUCOSE_FASTING', 'GLUCOSE_RANDOM'] },
  'plasma glucose': { reason: 'FASTING_OR_RANDOM_NOT_STATED', candidates: ['GLUCOSE_FASTING', 'GLUCOSE_RANDOM'] },
  ldl: { reason: 'METHOD_NOT_STATED', candidates: ['LDL_CALCULATED', 'LDL_DIRECT'] },
  'ldl cholesterol': { reason: 'METHOD_NOT_STATED', candidates: ['LDL_CALCULATED', 'LDL_DIRECT'] },
  testosterone: { reason: 'FREE_OR_TOTAL_NOT_STATED', candidates: ['TESTOSTERONE_TOTAL'] },
  insulin: { reason: 'FASTING_OR_RANDOM_NOT_STATED', candidates: ['INSULIN_FASTING'] },
};

export const LABORATORY_TEST_VOCABULARY: Vocabulary & { terms: readonly LabTestTerm[] } = {
  key: 'laboratory-test',
  title: 'Laboratory tests',
  version: 1,
  reviewStatus: 'NOT_CLINICALLY_REVIEWED',
  source: 'FEMME list of common laboratory tests for the conditions it serves, with published LOINC codes (LOINC copyright Regenstrief Institute, Inc., used under https://loinc.org/license); codes to be checked against an official LOINC release (TD-115)',
  terms: LAB_TEST_TERMS,
};

/**
 * The spelling a laboratory name is matched by (D3): Unicode compatibility form, lower case, every run of characters
 * other than letters, digits, "+" and "%" as one space, trimmed, and one leading "serum " or "s " removed. Nothing else.
 */
export function labSpelling(name: string): string {
  const plain = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+%]+/gu, ' ').trim();
  return plain.replace(/^(serum|s) (?=\S)/u, '');
}
