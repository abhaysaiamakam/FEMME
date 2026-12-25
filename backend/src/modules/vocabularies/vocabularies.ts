import { term, type Vocabulary } from './vocabulary.types.js';
import { WELLBEING_VOCABULARIES } from '../wellbeing/wellbeing-lists.js';
import { LABORATORY_TEST_VOCABULARY } from './laboratory-tests.js';
import { PAIN_FEELS } from '../pain/pain-lists.js';
import { BODY_AREAS } from '../pcos/pcos-lists.js';
import { MIGRAINE_VOCABULARIES } from '../migraine/migraine-lists.js';

const SOURCE_SPEC = 'FEMME product specification (lists of symptoms and observations named in sections 3 and 4)';

/** Symptoms she may log, from the cycle and condition lists of the specification. Labels only. */
export const SYMPTOM_VOCABULARY: Vocabulary = {
  key: 'symptom', title: 'Symptoms', version: 2, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: SOURCE_SPEC,
  terms: [
    term('CRAMPS', 'Cramps', ['cramp', 'period cramps', 'menstrual cramps']),
    term('PELVIC_PAIN', 'Pelvic pain', ['pelvic ache']),
    term('HEADACHE', 'Headache', ['headaches', 'head ache']),
    term('NAUSEA', 'Nausea', ['feeling sick']),
    term('LIGHT_SENSITIVITY', 'Sensitivity to light', ['light sensitivity', 'photophobia']),
    term('SOUND_SENSITIVITY', 'Sensitivity to sound', ['sound sensitivity', 'noise sensitivity']),
    term('BLOATING', 'Bloating'),
    term('FATIGUE', 'Fatigue', ['tiredness', 'tired']),
    term('LOW_ENERGY', 'Low energy'),
    term('LOW_MOOD', 'Low mood', ['feeling low']),
    term('IRRITABILITY', 'Irritability', ['irritable']),
    term('ANXIETY', 'Anxiety', ['anxious']),
    term('HOT_FLUSHES', 'Hot flushes', ['hot flashes', 'hot flush', 'hot flash']),
    term('NIGHT_SWEATS', 'Night sweats'),
    term('SLEEP_DISTURBANCE', 'Disturbed sleep', ['poor sleep', 'trouble sleeping']),
    term('ACNE', 'Acne', ['breakout', 'breakouts']),
    term('HAIR_LOSS', 'Hair loss'),
    term('HAIR_GROWTH', 'Unwanted hair growth', ['excess hair growth']),
    term('WEIGHT_CHANGE', 'Change in weight'),
    term('BREAST_TENDERNESS', 'Breast tenderness', ['sore breasts']),
    term('DIGESTIVE_UPSET', 'Digestive upset', ['stomach upset']),
    term('URINARY_SYMPTOMS', 'Urinary symptoms'),
    term('VAGINAL_DRYNESS', 'Vaginal dryness'),
    term('SPOTTING', 'Spotting'),
    term('HEAVY_BLEEDING', 'Heavy bleeding', ['heavy period', 'heavy periods']),
    // version 2 (H3 stage C): warning signs after a birth and in pregnancy that her safety rules can name
    term('FEVER', 'Fever', ['high temperature', 'raised temperature']),
    term('CHEST_PAIN', 'Chest pain', ['pain in my chest']),
    term('BREATHLESSNESS', 'Breathlessness', ['shortness of breath', 'short of breath', 'difficulty breathing']),
  ],
};

/** The other fertility indicators the specification names (REP-026). */
export const FERTILITY_INDICATOR_VOCABULARY: Vocabulary = {
  key: 'fertility-indicator', title: 'Other fertility indicators', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: SOURCE_SPEC,
  terms: [
    term('OVULATION_PAIN', 'Ovulation pain', ['mittelschmerz']),
    term('LIBIDO_CHANGE', 'Change in libido', ['libido']),
    term('BREAST_TENDERNESS', 'Breast tenderness', ['sore breasts']),
  ],
};

/** The condition modules the application offers; labels for choosing a module, never a diagnosis. */
export const CONDITION_MODULE_VOCABULARY: Vocabulary = {
  key: 'condition-module', title: 'Condition modules', version: 4, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: 'FEMME product specification (the specialised experiences of section 4)',
  terms: [
    term('PCOS', 'PCOS', ['pcos', 'pmos']),
    term('ENDOMETRIOSIS', 'Endometriosis'),
    term('MIGRAINE', 'Migraine', ['migraines', 'chronic migraine', 'menstrual migraine', 'migraine with aura', 'migraine without aura']),
    term('THYROID_CONDITION', 'Thyroid condition', ['thyroid', 'hypothyroidism', 'hyperthyroidism']),
    term('PMDD', 'PMDD'),
    term('ADENOMYOSIS', 'Adenomyosis'),
    term('PERIMENOPAUSE_MENOPAUSE', 'Perimenopause or menopause', ['perimenopause', 'menopause']),
  ],
};

export const DOSAGE_FORM_VOCABULARY: Vocabulary = {
  key: 'dosage-form', title: 'Form of a medication', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: 'Common plain-language forms; structural, no formulary',
  terms: [
    term('TABLET', 'Tablet', ['tablets', 'pill', 'pills']), term('CAPSULE', 'Capsule', ['capsules']), term('LIQUID', 'Liquid', ['syrup', 'solution']),
    term('INJECTION', 'Injection', ['injectable']), term('PATCH', 'Patch'), term('RING', 'Ring'), term('IMPLANT', 'Implant'),
    term('CREAM', 'Cream', ['gel', 'ointment']), term('PESSARY', 'Pessary'), term('INHALER', 'Inhaler'), term('DROPS', 'Drops'),
  ],
};

export const ROUTE_VOCABULARY: Vocabulary = {
  key: 'route', title: 'How a medication is taken', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: 'Common plain-language routes; structural, no formulary',
  terms: [
    term('ORAL', 'By mouth', ['oral', 'orally']), term('TOPICAL', 'On the skin', ['topical']), term('VAGINAL', 'Vaginal', ['vaginally']),
    term('INJECTION', 'Injected', ['injection']), term('INHALED', 'Inhaled', ['inhalation']), term('OTHER', 'Other'),
  ],
};

/** Mirrors the `MedicationFrequencyType` enum: the registry and the enum cannot disagree (conformance test). */
export const FREQUENCY_KIND_VOCABULARY: Vocabulary = {
  key: 'frequency-kind', title: 'How often a medication is taken', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: 'The medication schedule model',
  terms: [
    term('ONCE', 'Once'), term('DAILY', 'Every day'), term('WEEKLY', 'Every week'), term('SELECTED_DAYS', 'On selected days'),
    term('EVERY_N_DAYS', 'Every few days'), term('AS_NEEDED', 'As needed'),
  ],
};

/** Mirrors the `DocumentType` enum (HDF-033): no category is added here. */
export const DOCUMENT_CATEGORY_VOCABULARY: Vocabulary = {
  key: 'document-category', title: 'Kinds of document', version: 2, reviewStatus: 'NOT_CLINICALLY_REVIEWED', source: 'The document model',
  terms: [
    term('LAB_REPORT', 'Laboratory report'), term('PRESCRIPTION', 'Prescription'), term('SCAN_REPORT', 'Scan report'),
    term('DISCHARGE_SUMMARY', 'Discharge summary'), term('MEDICAL_HISTORY', 'Medical history'), term('OTHER', 'Other'),
    // Version 2 (M5.2, DOC-009).
    { ...term('MEDICAL_CERTIFICATE', 'Medical certificate'), since: 2 },
  ],
};

export const VOCABULARIES: readonly Vocabulary[] = [
  SYMPTOM_VOCABULARY, FERTILITY_INDICATOR_VOCABULARY, CONDITION_MODULE_VOCABULARY, DOSAGE_FORM_VOCABULARY, ROUTE_VOCABULARY,
  FREQUENCY_KIND_VOCABULARY, DOCUMENT_CATEGORY_VOCABULARY,
  // M10.1 (activity kinds, food groups, drink kinds, pain locations).
  ...WELLBEING_VOCABULARIES, ...MIGRAINE_VOCABULARIES, BODY_AREAS, PAIN_FEELS,
  // M5.5: laboratory tests, with LOINC codes.
  LABORATORY_TEST_VOCABULARY,
];
