/**
 * Why nothing was said, in plain words (M14.4 D29, PRO-061). Every reason code the policy can give has a sentence here; a test holds that none
 * is missing. English only for now (labelled as the fallback to her language); no sentence names a value or a record.
 */
export const REASONS: Readonly<Record<string, string>> = {
  MASTER_OFF: 'You have not switched on FEMME pointing things out by itself.',
  KIND_OFF: 'You did not choose this kind of thing to be pointed out.',
  OUTSIDE_WINDOW: 'It was not the time of day you chose.',
  NO_SUPPORT: 'There was nothing in your records to base it on.',
  SUPPORT_UNKNOWN: 'FEMME could not check what it was based on, so it said nothing.',
  FINDING_STALE: 'What it was based on is being recalculated, so it waits.',
  FINDING_SUPERSEDED: 'A newer calculation replaced what it was based on.',
  FINDING_NO_RESULT: 'There was not enough recorded for a result yet.',
  RECORD_DELETED: 'A record it was based on was removed.',
  RECORD_CHANGED: 'A record it was based on has changed since.',
  EXPIRED: 'It was no longer timely.',
  NOT_YET_VALID: 'It is not time for it yet.',
  LOW_VALUE: 'It was not important enough to interrupt you.',
  NOT_SELECTED: 'Something else was more useful today.',
  CAP_DAY: 'One a day is the most FEMME will point out.',
  CAP_WEEK: 'Two in a week is the most FEMME will point out.',
  GAP: 'FEMME leaves two days between things it points out.',
  KIND_PAUSED: 'You dismissed this kind three times, so it is paused for a while.',
  DUPLICATE: 'You were already told about this.',
  THREAD_ACTIVE: 'An earlier note about this is still waiting for you.',
  THREAD_CLOSED: 'You dismissed this twice, so it is left alone for a while.',
  FOLLOW_UP_LIMIT: 'FEMME does not follow up on one subject more than twice.',
  FOLLOW_UP_TOO_SOON: 'It is too soon to follow up on this.',
  SAME_INPUT: 'Nothing new has been recorded since the last time.',
  SUBJECT_NOT_SELF: 'This is not about you.',
  SAFETY_HOLD: 'A safety message came first, so this waits.',
  CRISIS_HOLD: 'This waits out of care, after a difficult moment.',
  SAFETY_HANDOFF: 'This belongs with safety guidance, which FEMME keeps separate.',
  CONTEXT_PREGNANCY_ENDED: 'This is held back out of care, for a while.',
  CONTEXT_NOT_TRYING: 'You said you stopped trying to conceive, so this is left out.',
  CONTEXT_PERIODS_STOPPED: 'You said your periods have stopped, so estimates are left out.',
  MODULE_NOT_ENABLED: 'You have not switched on the part of FEMME this belongs to.',
  DOMAIN_NOT_AVAILABLE: 'FEMME cannot look at this kind of information yet.',
  TONE_NOT_ALLOWED: 'It could not be said in a suitable way.',
  PROVIDER_FAILED: 'Part of FEMME could not be reached, so it said nothing from there.',
  LOOK_NOW_REQUEST: 'You asked FEMME to look now.',
};

/** What a consent stands for, in words: for "what did FEMME look at". */
export const DOMAIN_WORDS: Readonly<Record<string, string>> = {
  FINDINGS: 'the comparisons FEMME made from your records',
  RECORDS: 'your symptoms and periods',
  CYCLE_PREDICTIONS: 'your cycle estimates',
  DOCUMENTS: 'your documents waiting for review',
  MEDICATIONS: 'your medicine list',
  LIFE_STAGE: 'the stage of your journey you confirmed',
  APPOINTMENTS: 'appointments you recorded',
  GOALS: 'goals you set',
  LIFESTYLE: 'your sleep and daily routine',
};

/** The sentence for a reason code; a code with a domain suffix (NO_CONSENT_FINDINGS) names what FEMME was not allowed to look at. */
export function sentenceFor(code: string): string {
  if (REASONS[code]) return REASONS[code] as string;
  const consent = /^NO_CONSENT_([A-Z_]+)$/.exec(code);
  if (consent) return `You have not allowed FEMME to look at ${DOMAIN_WORDS[consent[1] as string] ?? 'this kind of information'}.`;
  return 'FEMME held this back.';
}
