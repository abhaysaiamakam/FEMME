import type { PermissionScope } from '../../access-control/constants/permission-scopes.js';

/** Goal catalogue v1 (plan §3.7; owner-reviewed 2026-12-05). Keys are never reused. */
export const GOAL_CATALOGUE_V1 = {
  UNDERSTAND_MY_CYCLE: 'Understand my menstrual cycle',
  TRACK_SYMPTOMS: 'Keep track of my symptoms',
  ORGANISE_RECORDS: 'Keep my health records in one place',
  PREPARE_FOR_APPOINTMENTS: 'Prepare for healthcare appointments',
  MEDICATION_ROUTINE: 'Keep up with my medication routine',
  PLAN_PREGNANCY: 'Plan for a future pregnancy',
  NOTICE_SLEEP: 'Pay attention to my sleep',
  STAY_ACTIVE: 'Stay physically active',
  OTHER: 'Her own goal',
} as const;
export type GoalKey = keyof typeof GOAL_CATALOGUE_V1;
export const SENSITIVE_GOALS: readonly GoalKey[] = ['PLAN_PREGNANCY'];

export type SectionKey =
  | 'reproductive-history'
  | 'pregnancies'
  | 'contraception'
  | 'allergies'
  | 'family-history'
  | 'lifestyle'
  | 'goals';

export type AssertionSection =
  | 'ALLERGIES'
  | 'MEDICAL_HISTORY'
  | 'PREGNANCIES'
  | 'CONTRACEPTION'
  | 'FAMILY_HISTORY'
  | 'REPRODUCTIVE_HISTORY'
  | 'LIFESTYLE';

export interface SectionDefinition {
  key: SectionKey;
  /** Prisma delegate name. */
  delegate: 'reproductiveHistory' | 'pregnancy' | 'contraceptionPeriod' | 'allergy' | 'familyHistoryEntry' | 'lifestyleProfile' | 'healthGoal';
  table: string;
  resourceType: string;
  /** Required scope (§5.1). Goals are owner-only: no share route exists. */
  scope: PermissionScope;
  shareable: boolean;
  /** One row per user (upsert) or a list. */
  kind: 'single' | 'list';
  /** Calendar date fields: API name = column `<name>`, precision column `<prefix>Precision`. */
  dates: Array<{ field: string; precisionColumn: string }>;
  /** Fields whose change alone is a status change (ADR-043). */
  statusFields: readonly string[];
  assertionSection?: AssertionSection;
  /** Columns maintained by the database, never returned. */
  hidden: readonly string[];
}

export const SECTIONS: Record<SectionKey, SectionDefinition> = {
  'reproductive-history': {
    key: 'reproductive-history', delegate: 'reproductiveHistory', table: 'ReproductiveHistory', resourceType: 'REPRODUCTIVE_HISTORY',
    scope: 'REPRODUCTIVE_HEALTH', shareable: true, kind: 'single',
    dates: [{ field: 'menarcheOn', precisionColumn: 'menarchePrecision' }],
    statusFields: [], assertionSection: 'REPRODUCTIVE_HISTORY', hidden: [],
  },
  pregnancies: {
    key: 'pregnancies', delegate: 'pregnancy', table: 'Pregnancy', resourceType: 'PREGNANCY_RECORD',
    scope: 'PREGNANCY', shareable: true, kind: 'list',
    dates: [{ field: 'startedOn', precisionColumn: 'startedPrecision' }, { field: 'endedOn', precisionColumn: 'endedPrecision' }],
    statusFields: ['status', 'endedOn', 'endedPrecision'], assertionSection: 'PREGNANCIES', hidden: [],
  },
  contraception: {
    key: 'contraception', delegate: 'contraceptionPeriod', table: 'ContraceptionPeriod', resourceType: 'CONTRACEPTION_PERIOD',
    scope: 'REPRODUCTIVE_HEALTH', shareable: true, kind: 'list',
    dates: [{ field: 'startedOn', precisionColumn: 'startedPrecision' }, { field: 'endedOn', precisionColumn: 'endedPrecision' }],
    statusFields: ['isCurrent', 'endedOn', 'endedPrecision'], assertionSection: 'CONTRACEPTION', hidden: [],
  },
  allergies: {
    key: 'allergies', delegate: 'allergy', table: 'Allergy', resourceType: 'ALLERGY',
    scope: 'ALLERGIES', shareable: true, kind: 'list',
    dates: [{ field: 'onsetOn', precisionColumn: 'onsetPrecision' }, { field: 'assessedOn', precisionColumn: 'assessedPrecision' }],
    statusFields: ['clinicalStatus'], assertionSection: 'ALLERGIES', hidden: ['substanceNormalized'],
  },
  'family-history': {
    key: 'family-history', delegate: 'familyHistoryEntry', table: 'FamilyHistoryEntry', resourceType: 'FAMILY_HISTORY_ENTRY',
    scope: 'FAMILY_HISTORY', shareable: true, kind: 'list',
    dates: [], statusFields: [], assertionSection: 'FAMILY_HISTORY', hidden: [],
  },
  lifestyle: {
    key: 'lifestyle', delegate: 'lifestyleProfile', table: 'LifestyleProfile', resourceType: 'LIFESTYLE_PROFILE',
    scope: 'LIFESTYLE', shareable: true, kind: 'single',
    dates: [], statusFields: [], assertionSection: 'LIFESTYLE', hidden: [],
  },
  goals: {
    key: 'goals', delegate: 'healthGoal', table: 'HealthGoal', resourceType: 'HEALTH_GOAL',
    scope: 'PROFILE', shareable: false, kind: 'list',
    dates: [], statusFields: ['status'], hidden: ['customTextNormalized'],
  },
};

/**
 * Assertion section → every scope its assertion is read under (§3.8, §5.1,
 * plan amendment 3). An assertion requires each scope under which a
 * contradicting entry of its section can be read, so neither its value nor
 * its supersession reveals an entry the reader cannot see. Medical history
 * spans conditions, events, and gynaecological/obstetric events.
 */
export const ASSERTION_SCOPES: Record<AssertionSection, readonly PermissionScope[]> = {
  ALLERGIES: ['ALLERGIES'],
  MEDICAL_HISTORY: ['CONDITIONS', 'HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'],
  PREGNANCIES: ['PREGNANCY'],
  CONTRACEPTION: ['REPRODUCTIVE_HEALTH'],
  FAMILY_HISTORY: ['FAMILY_HISTORY'],
  REPRODUCTIVE_HISTORY: ['REPRODUCTIVE_HEALTH'],
  LIFESTYLE: ['LIFESTYLE'],
};

/** Applicability matrix (§3.8): which assertions a section accepts. */
export const ASSERTION_APPLICABILITY: Record<AssertionSection, { NONE_KNOWN: boolean; PREFER_NOT_TO_SAY: boolean }> = {
  ALLERGIES: { NONE_KNOWN: true, PREFER_NOT_TO_SAY: true },
  MEDICAL_HISTORY: { NONE_KNOWN: true, PREFER_NOT_TO_SAY: true },
  PREGNANCIES: { NONE_KNOWN: true, PREFER_NOT_TO_SAY: true },
  CONTRACEPTION: { NONE_KNOWN: true, PREFER_NOT_TO_SAY: true },
  FAMILY_HISTORY: { NONE_KNOWN: true, PREFER_NOT_TO_SAY: true },
  REPRODUCTIVE_HISTORY: { NONE_KNOWN: false, PREFER_NOT_TO_SAY: true },
  LIFESTYLE: { NONE_KNOWN: false, PREFER_NOT_TO_SAY: true },
};

export const ASSERTION_ROUTE_KEYS: Record<string, AssertionSection> = {
  allergies: 'ALLERGIES',
  'medical-history': 'MEDICAL_HISTORY',
  pregnancies: 'PREGNANCIES',
  contraception: 'CONTRACEPTION',
  'family-history': 'FAMILY_HISTORY',
  'reproductive-history': 'REPRODUCTIVE_HISTORY',
  lifestyle: 'LIFESTYLE',
};
