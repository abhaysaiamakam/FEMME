import type { ConditionDefinition } from '../condition-modules/condition-definitions.js';

/**
 * The endometriosis and adenomyosis modules (M10.6, M10.7). Not clinically reviewed; each opens only with an approved pack
 * (none exists) or in preview. Recording the condition asks whether to switch its module on.
 */
export const ENDOMETRIOSIS_DEFINITION: ConditionDefinition = {
  key: 'endometriosis',
  version: 1,
  conditionCodes: ['ENDOMETRIOSIS'],
  symptomCodes: ['PELVIC_PAIN', 'CRAMPS', 'DIGESTIVE_UPSET', 'URINARY_SYMPTOMS', 'FATIGUE', 'LOW_MOOD', 'ANXIETY'],
  measurementTypes: [],
  labTestCodes: [],
  checkInKinds: ['FATIGUE', 'MOOD'],
  kinds: ['periods', 'bleeding'],
  reportSections: ['conditions', 'symptoms', 'periods', 'bleeding', 'medications', 'events', 'check-ins'],
  contentSlots: [],
  packKey: 'endometriosis-pack',
  offerOnCondition: true,
};

export const ADENOMYOSIS_DEFINITION: ConditionDefinition = {
  key: 'adenomyosis',
  version: 1,
  conditionCodes: ['ADENOMYOSIS'],
  symptomCodes: ['PELVIC_PAIN', 'CRAMPS', 'BLOATING', 'FATIGUE'],
  measurementTypes: [],
  labTestCodes: [],
  checkInKinds: ['FATIGUE', 'ENERGY'],
  kinds: ['periods', 'bleeding'],
  reportSections: ['conditions', 'symptoms', 'periods', 'bleeding', 'medications', 'events', 'check-ins'],
  contentSlots: [],
  packKey: 'adenomyosis-pack',
  offerOnCondition: true,
};
