import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The PCOS module (M10.4). Its categories and marker list are not clinically reviewed; it opens only with an approved pack
 * (none exists) or in preview. Guidance since May 2026 calls the condition PMOS; her words are recognised either way.
 */
export const PCOS_DEFINITION: ConditionDefinition = {
  key: 'pcos',
  version: 1,
  conditionCodes: ['PCOS'],
  symptomCodes: ['ACNE', 'HAIR_GROWTH', 'HAIR_LOSS', 'WEIGHT_CHANGE', 'FATIGUE', 'LOW_MOOD', 'ANXIETY'],
  measurementTypes: ['WEIGHT', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BLOOD_GLUCOSE'],
  // What she already has is filtered to these; the list does not say a test is missing or needed.
  labTestCodes: [
    'TESTOSTERONE_TOTAL', 'SHBG', 'DHEA_S', 'AMH', 'FSH', 'LH', 'PROLACTIN', 'HYDROXYPROGESTERONE_17', 'TSH',
    'GLUCOSE_FASTING', 'GLUCOSE_RANDOM', 'HBA1C', 'INSULIN_FASTING', 'CHOLESTEROL_TOTAL', 'HDL', 'LDL_CALCULATED', 'LDL_DIRECT', 'TRIGLYCERIDES',
  ],
  checkInKinds: ['MOOD', 'STRESS'],
  kinds: ['periods', 'bleeding', 'sleep', 'activity', 'food'],
  reportSections: ['conditions', 'symptoms', 'periods', 'bleeding', 'medications', 'events', 'measurements', 'laboratory', 'check-ins', 'sleep', 'activity', 'food'],
  contentSlots: [],
  packKey: 'pcos-pack',
  // M10.4 D2: asked, never switched on by itself.
  offerOnCondition: true,
};
