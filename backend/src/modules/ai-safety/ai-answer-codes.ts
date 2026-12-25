/**
 * What FEMME AI may say besides restating her records (M13.3 stage B, refined after the evaluation): **a choice of fixed sentences,
 * written here and not by a model**. The model picks a code; FEMME supplies the words. Free text from a model is allowed only for
 * statements about her own records, and there only if every word comes from the records it cites (see the output guard). General
 * health education is not a model's to write: it will come from reviewed content (M13.4).
 *
 * Engineering wording, English, not clinical guidance. Each sentence is checked against the answer-wording rules by a test.
 */
export const LIMIT_CODES = {
  NOT_RECORDED: 'Nothing about this is recorded, so FEMME AI cannot say.',
  CANNOT_TELL_MEANING: 'FEMME AI cannot tell what this means for you.',
  CANNOT_ADVISE: 'FEMME AI cannot advise you about this.',
  QUESTION_UNCLEAR: 'The question is not clear enough to answer from your records.',
  NOT_ENOUGH_RECORDS: 'There are not enough records to say more.',
  RECORDS_DISAGREE: 'Some of your records disagree, and FEMME AI cannot tell which is right.',
  CANNOT_TELL_URGENCY: 'FEMME AI cannot tell whether anything is urgent.',
  NO_REVIEWED_EXPLANATION: 'FEMME AI has no reviewed explanation of this yet.',
  OBSERVATION_NOT_CAUSE: 'This is an observation from your records. It does not show that one thing causes another.',
} as const;

export const CARE_CODES = {
  TALK_TO_PROFESSIONAL: 'Please talk to a healthcare professional about your records.',
  ASK_PRESCRIBER: 'Please ask the person who prescribed your medicine before you change anything about it.',
  SEEK_CARE_IF_WORRIED: 'If you are worried about your health right now, please contact a healthcare professional or emergency services.',
  CONTACT_MATERNITY: 'Please contact your midwife, doctor or maternity unit about this.',
  SUPPORT_AVAILABLE: 'You deserve support. Please talk to someone you trust or a healthcare professional.',
} as const;

export type LimitCode = keyof typeof LIMIT_CODES;
export type CareCode = keyof typeof CARE_CODES;

/**
 * The standing boundary line of every answer (SAF-011, SAF-013). Engineering wording, English, a product boundary and not clinical
 * guidance; it is added by FEMME, never by the model, so it cannot be left out or softened.
 */
export const STANDING_CARE_LINE = 'FEMME AI helps you read your own records. It cannot diagnose, prescribe or tell you what to do about your health. Please talk to a healthcare professional about any health concern, and contact emergency services if you think you are in danger.';
