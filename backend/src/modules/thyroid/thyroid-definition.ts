import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The thyroid module (M10.5). Underactive and overactive thyroid share it. Results are shown as printed, with each report's
 * own range: nothing here judges a value, names a trend or says anything about a dose. Not clinically reviewed; opens only
 * with an approved pack (none exists) or in preview.
 */
export const THYROID_DEFINITION: ConditionDefinition = {
  key: 'thyroid',
  version: 1,
  conditionCodes: ['THYROID_CONDITION'],
  symptomCodes: ['FATIGUE', 'LOW_ENERGY', 'LOW_MOOD', 'ANXIETY', 'WEIGHT_CHANGE', 'HAIR_LOSS', 'SLEEP_DISTURBANCE'],
  measurementTypes: ['WEIGHT'],
  labTestCodes: ['TSH', 'T4_FREE', 'T4_TOTAL', 'T3_FREE', 'T3_TOTAL', 'ANTI_TPO'],
  checkInKinds: ['MOOD', 'ENERGY', 'FATIGUE'],
  kinds: ['sleep'],
  reportSections: ['conditions', 'symptoms', 'medications', 'events', 'measurements', 'laboratory', 'check-ins', 'sleep'],
  contentSlots: [],
  packKey: 'thyroid-pack',
  offerOnCondition: true,
};
