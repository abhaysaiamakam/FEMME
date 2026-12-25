/** D12: a filing label only, never a statement about her. The database holds the same list. */
export const DOCUMENT_LIFE_STAGES = [
  'MENSTRUAL_HEALTH',
  'TRYING_TO_CONCEIVE',
  'PREGNANCY',
  'POSTPARTUM',
  'PERIMENOPAUSE',
  'MENOPAUSE',
  'GENERAL',
] as const;
export type DocumentLifeStage = (typeof DOCUMENT_LIFE_STAGES)[number];

export const MAX_TAG_LABEL = 80;
export const MAX_TAGS_PER_DOCUMENT = 20;
export const MAX_TAGS_PER_PERSON = 200;
