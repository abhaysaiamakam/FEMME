import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The perimenopause and menopause module (M10.9). It never says which stage she is in (D2). Vaginal symptoms are ordinary
 * symptom records, so a symptom share still includes them until sharing is redesigned (D3; CND-MEN-006 stays open). Not
 * clinically reviewed; opens only with an approved pack (none exists) or in preview.
 */
export const MENOPAUSE_DEFINITION: ConditionDefinition = {
  key: 'menopause',
  version: 1,
  conditionCodes: ['PERIMENOPAUSE_MENOPAUSE'],
  symptomCodes: [
    'HOT_FLUSHES', 'NIGHT_SWEATS', 'SLEEP_DISTURBANCE', 'LOW_MOOD', 'IRRITABILITY', 'ANXIETY', 'VAGINAL_DRYNESS',
    'URINARY_SYMPTOMS', 'FATIGUE', 'LOW_ENERGY', 'WEIGHT_CHANGE',
  ],
  measurementTypes: ['WEIGHT'],
  labTestCodes: [],
  checkInKinds: ['MOOD', 'ENERGY', 'FATIGUE'],
  kinds: ['periods', 'bleeding', 'sleep', 'activity', 'food'],
  reportSections: ['conditions', 'symptoms', 'periods', 'bleeding', 'medications', 'events', 'measurements', 'check-ins', 'sleep', 'activity', 'food'],
  contentSlots: [],
  packKey: 'menopause-pack',
  offerOnCondition: true,
};
