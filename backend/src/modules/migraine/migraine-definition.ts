import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The migraine module (M10.3): the first shipped condition. Its categories are not clinically reviewed; it opens only with
 * an approved pack (none exists) or in preview.
 */
export const MIGRAINE_DEFINITION: ConditionDefinition = {
  key: 'migraine',
  version: 1,
  conditionCodes: ['MIGRAINE'],
  symptomCodes: ['HEADACHE', 'NAUSEA', 'LIGHT_SENSITIVITY', 'SOUND_SENSITIVITY'],
  measurementTypes: [],
  labTestCodes: [],
  checkInKinds: ['STRESS'],
  // Shown beside her episodes by date; nothing counts or compares them (M10.3 plan D6).
  kinds: ['periods', 'bleeding', 'sleep', 'food', 'hydration'],
  reportSections: ['conditions', 'symptoms', 'medications', 'periods', 'bleeding', 'sleep', 'check-ins', 'food', 'hydration'],
  contentSlots: [],
  packKey: 'migraine-pack',
};
