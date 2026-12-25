import type { DomainKey } from './domain-registry.js';

/**
 * What kind of thing FEMME may raise on its own (M14.4 D17, PRO-051). Fifteen kinds, each with the domain it reads, its tone, the
 * support it needs and the sensitivities it may carry. A kind is **only a description**: the work of finding candidates belongs to a
 * provider, the decision to say one to the policy. Adding a kind here without templates in four languages fails the build.
 */
export type ToneClass = 'INFORMATIVE' | 'GENTLE_CHECK' | 'EDUCATIONAL' | 'ROUTINE';

/** What a candidate rests on (D19). An estimate is always labelled as one. */
export type SupportClass = 'FINDING_RESULT' | 'OPEN_RECORD' | 'CONFIRMED_RECORD' | 'PREDICTION_ESTIMATE' | 'USER_REQUEST';

/** Contexts where an unasked message can hurt (D30). */
export type SensitivityTag = 'FERTILITY' | 'PREGNANCY' | 'POSTPARTUM' | 'BABY' | 'MOOD' | 'SEXUAL_HEALTH';

export const KIND_KEYS = [
  'NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MILESTONE_EDUCATION', 'PERIODIC_SUMMARY',
  'UPCOMING_EXPECTED', 'DOCUMENT_REVIEW_PENDING', 'MEDICATION_LIST_CHECK', 'GOAL_PROGRESS', 'APPOINTMENT_PREP', 'ANALYSIS_READY',
  'MORE_NEEDED', 'PATTERN_HEADS_UP', 'ROUTINE_CHANGE',
] as const;
export type KindKey = (typeof KIND_KEYS)[number];

export interface KindSpec {
  key: KindKey;
  /** Which of the product modes of PRO-047 it serves. */
  mode: 'NOTICE' | 'COMPARE' | 'PATTERN' | 'FOLLOW_UP' | 'ROUTINE' | 'SUMMARY' | 'EDUCATION' | 'PREPARE';
  domain: DomainKey;
  tone: ToneClass;
  supportClasses: readonly SupportClass[];
  /** The sensitivities a candidate of this kind may carry (a provider sets the ones that apply). */
  mayBeSensitive: readonly SensitivityTag[];
  /** Whether items about the same subject form a thread with follow-ups (D22). */
  threadable: boolean;
  /** The wording is about her health observations (as opposed to a routine, an estimate or a prompt to review something). */
  healthTagged: boolean;
  /** The module keys of which at least one must be enabled for her (a woman who never enabled a module is never offered its kind). Empty: none needed. */
  requiresModule: readonly string[];
  /** Estimates carry the estimate notice and a confidence band. */
  estimate: boolean;
  /** Pregnancy-tagged items are created and delivered only while an ongoing pregnancy record exists (M12.1 guard). */
  pregnancyTagged: boolean;
  /** The order in which equal scores are broken: lower first. */
  priority: number;
}

const kind = (spec: KindSpec): KindSpec => spec;

export const KINDS: Readonly<Record<KindKey, KindSpec>> = {
  NOTICE_CHANGE: kind({ key: 'NOTICE_CHANGE', mode: 'NOTICE', domain: 'FINDINGS', tone: 'INFORMATIVE', supportClasses: ['FINDING_RESULT'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'MOOD'], threadable: true, healthTagged: true, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 1 }),
  REVIEW_PATTERN: kind({ key: 'REVIEW_PATTERN', mode: 'PATTERN', domain: 'FINDINGS', tone: 'INFORMATIVE', supportClasses: ['FINDING_RESULT'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'MOOD'], threadable: true, healthTagged: true, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 2 }),
  FOLLOW_UP_EPISODE: kind({ key: 'FOLLOW_UP_EPISODE', mode: 'FOLLOW_UP', domain: 'RECORDS', tone: 'GENTLE_CHECK', supportClasses: ['OPEN_RECORD'], mayBeSensitive: ['MOOD'], threadable: false, healthTagged: true, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 4 }),
  INCOMPLETE_RECORD: kind({ key: 'INCOMPLETE_RECORD', mode: 'FOLLOW_UP', domain: 'RECORDS', tone: 'GENTLE_CHECK', supportClasses: ['OPEN_RECORD'], mayBeSensitive: [], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 6 }),
  MILESTONE_EDUCATION: kind({ key: 'MILESTONE_EDUCATION', mode: 'EDUCATION', domain: 'LIFE_STAGE', tone: 'EDUCATIONAL', supportClasses: ['CONFIRMED_RECORD'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'BABY'], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 8 }),
  PERIODIC_SUMMARY: kind({ key: 'PERIODIC_SUMMARY', mode: 'SUMMARY', domain: 'RECORDS', tone: 'ROUTINE', supportClasses: ['USER_REQUEST'], mayBeSensitive: [], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 9 }),
  UPCOMING_EXPECTED: kind({ key: 'UPCOMING_EXPECTED', mode: 'ROUTINE', domain: 'CYCLE_PREDICTIONS', tone: 'INFORMATIVE', supportClasses: ['PREDICTION_ESTIMATE'], mayBeSensitive: ['FERTILITY'], threadable: false, healthTagged: false, requiresModule: ['cycle-tracking'], estimate: true, pregnancyTagged: false, priority: 5 }),
  DOCUMENT_REVIEW_PENDING: kind({ key: 'DOCUMENT_REVIEW_PENDING', mode: 'FOLLOW_UP', domain: 'DOCUMENTS', tone: 'GENTLE_CHECK', supportClasses: ['OPEN_RECORD'], mayBeSensitive: [], threadable: false, healthTagged: false, requiresModule: ['documents'], estimate: false, pregnancyTagged: false, priority: 3 }),
  MEDICATION_LIST_CHECK: kind({ key: 'MEDICATION_LIST_CHECK', mode: 'FOLLOW_UP', domain: 'MEDICATIONS', tone: 'GENTLE_CHECK', supportClasses: ['OPEN_RECORD'], mayBeSensitive: [], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 7 }),
  GOAL_PROGRESS: kind({ key: 'GOAL_PROGRESS', mode: 'NOTICE', domain: 'GOALS', tone: 'INFORMATIVE', supportClasses: ['CONFIRMED_RECORD'], mayBeSensitive: ['FERTILITY', 'PREGNANCY'], threadable: true, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 10 }),
  APPOINTMENT_PREP: kind({ key: 'APPOINTMENT_PREP', mode: 'PREPARE', domain: 'APPOINTMENTS', tone: 'INFORMATIVE', supportClasses: ['CONFIRMED_RECORD'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM'], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 2 }),
  ANALYSIS_READY: kind({ key: 'ANALYSIS_READY', mode: 'COMPARE', domain: 'FINDINGS', tone: 'INFORMATIVE', supportClasses: ['FINDING_RESULT'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'MOOD'], threadable: true, healthTagged: true, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 3 }),
  MORE_NEEDED: kind({ key: 'MORE_NEEDED', mode: 'COMPARE', domain: 'FINDINGS', tone: 'INFORMATIVE', supportClasses: ['OPEN_RECORD'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'MOOD'], threadable: false, healthTagged: true, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 13 }),
  PATTERN_HEADS_UP: kind({ key: 'PATTERN_HEADS_UP', mode: 'PATTERN', domain: 'FINDINGS', tone: 'INFORMATIVE', supportClasses: ['PREDICTION_ESTIMATE'], mayBeSensitive: ['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'MOOD'], threadable: false, healthTagged: true, requiresModule: [], estimate: true, pregnancyTagged: false, priority: 14 }),
  ROUTINE_CHANGE: kind({ key: 'ROUTINE_CHANGE', mode: 'NOTICE', domain: 'BEHAVIOUR', tone: 'GENTLE_CHECK', supportClasses: ['CONFIRMED_RECORD'], mayBeSensitive: [], threadable: false, healthTagged: false, requiresModule: [], estimate: false, pregnancyTagged: false, priority: 15 }),
};

export const isKindKey = (value: string): value is KindKey => (KIND_KEYS as readonly string[]).includes(value);
