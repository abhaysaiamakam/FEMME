import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The PMDD module (M10.8). Her private daily entries are its own table; everything else it shows is her shared records.
 * It never scores, screens or diagnoses, asks nothing about self-harm (D2), and is released only while a help resource is
 * verified (D3, H10). Not clinically reviewed; opens only with an approved pack (none exists) or in preview.
 */
export const PMDD_DEFINITION: ConditionDefinition = {
  key: 'pmdd',
  version: 1,
  conditionCodes: ['PMDD'],
  symptomCodes: [
    'LOW_MOOD', 'IRRITABILITY', 'ANXIETY', 'FATIGUE', 'LOW_ENERGY', 'SLEEP_DISTURBANCE', 'BLOATING', 'CRAMPS',
    'BREAST_TENDERNESS', 'HEADACHE',
  ],
  measurementTypes: [],
  labTestCodes: [],
  checkInKinds: ['MOOD', 'ENERGY', 'STRESS'],
  kinds: ['periods', 'sleep', 'activity'],
  reportSections: ['conditions', 'symptoms', 'periods', 'medications', 'events', 'check-ins', 'sleep', 'activity'],
  contentSlots: [],
  packKey: 'pmdd-pack',
  offerOnCondition: true,
  requiresHelpResource: true,
};
