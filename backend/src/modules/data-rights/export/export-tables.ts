/**
 * How each exported table is read for one subject (plan §3.3, D5). The registry says **whether** a table is in the
 * export; this says **how**: which rows are hers, and which columns are left out. A test requires the two to name the
 * same tables. Column and table names here are fixed code, never input.
 */
export interface ExportTable {
  /** SQL condition on alias `t`; `$1` is her account id. */
  rows: string;
  /** Columns never written: secrets, internal storage references and other people's identities. */
  omit?: readonly string[];
  /** A replacement for the whole row object, for tables where only chosen facts may leave. */
  shape?: string;
  /** The CSV columns of a shaped table, from the table's own column names. */
  header?: (columns: readonly string[]) => string[];
}

const own = (omit?: readonly string[]): ExportTable => ({ rows: 't."userId" = $1', ...(omit ? { omit } : {}) });

export const EXPORT_TABLES: Record<string, ExportTable> = {
  User: { rows: 't."id" = $1', omit: ['passwordHash'] },
  HealthProfile: own(),
  ProfileLegacyData: own(),
  UserPreferences: own(),
  NotificationPreference: own(),
  NotificationSettings: own(),
  NotificationCategoryControl: own(),
  Notification: own(['dedupeKey']),
  NotificationDelivery: own(),
  OnboardingState: own(),
  JourneySelection: own(),
  PreferenceEntry: own(),
  PreferenceChange: own(),
  EngagementDay: own(),
  AdaptationFeedback: own(),
  ReportDraft: own(['model']),
  ReportArtefact: own(['storageKey']),
  ProactiveObservation: own(),
  BehaviourSetting: own(),
  BehaviourDay: own(),
  ProactiveKindStat: own(),
  ProactiveDecision: own(),
  AdaptationOutcome: own(),
  PersonalisationControl: own(),
  OnboardingStepControl: own(),
  ModuleSelection: own(),
  MedicalCondition: own(),
  HealthEvent: own(),
  SymptomEntry: own(),
  CycleRecord: own(),
  BleedingDay: own(),
  PmddDay: own(),
  TryingPeriod: own(),
  LifeStageEntry: own(),
  PregnancyDating: own(),
  PregnancyMilestone: own(),
  Appointment: own(),
  MovementSession: own(),
  Contraction: own(),
  FeedingEntry: own(),
  PlanItem: own(),
  AppointmentNote: own(),
  PregnancyBodyChange: own(),
  PregnancyPhoto: own(['storageKey']),
  PregnancyTest: own(),
  AttemptDay: own(),
  FertilityLogSetting: own(),
  AiSetting: own(),
  AiConversation: own(),
  AiMemoryItem: own(),
  AiTrace: own(),
  AiMessage: own(),
  AiMessageFeedback: own(),
  AiRecordDraft: own(),
  FertilityDocument: own(),
  SafetyNotice: own(),
  ReproductiveObservation: own(),
  ReproductiveHistory: own(),
  Pregnancy: own(),
  ContraceptionPeriod: own(),
  Allergy: own(),
  FamilyHistoryEntry: own(),
  LifestyleProfile: own(),
  HealthGoal: own(),
  ProfileSectionAssertion: own(),
  Medication: own(),
  MedicationSchedule: own(),
  CheckInSchedule: own(),
  LoggingReminder: own(),
  PeriodsStoppedStatement: own(),
  NoHormonalMedicinesStatement: own(),
  PatternSearchSetting: own(),
  CheckInPreference: own(),
  CheckInOccurrence: own(),
  LabFollowUpReminder: own(),
  MedicationReminderSetting: own(),
  MedicationReminderPreference: own(),
  MedicationReminder: own(),
  MedicationDoseLog: own(),
  MigraineEpisode: own(),
  SkinHairDetail: own(),
  PainDetail: own(),
  PainDetailMedicine: own(),
  MigraineEpisodeMedicine: own(),
  MedicationReaction: own(),
  Measurement: own(),
  LaboratoryResult: own(),
  SleepEntry: own(),
  ActivityEntry: own(),
  FoodEntry: own(),
  HydrationEntry: own(),
  WellbeingCheckIn: own(),
  JournalEntry: own(),
  RecordRevision: own(['actorId']),
  DuplicateDecision: own(['actorId', 'undoneById']),
  MedicalDocument: own(['storageKey']),
  DocumentTag: own(['valueKey']),
  DocumentConditionMention: own(),
  ConditionPromptRefusal: own(),
  DocumentTagLink: own(),
  DocumentEvent: own(),
  DocumentExtraction: { rows: 'EXISTS (SELECT 1 FROM "MedicalDocument" d WHERE d."id" = t."documentId" AND d."userId" = $1)' },
  DocumentObservation: {
    rows: 'EXISTS (SELECT 1 FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId" WHERE e."id" = t."extractionId" AND d."userId" = $1)',
    omit: ['reviewedById'],
  },
  DocumentObservationReview: {
    rows: 'EXISTS (SELECT 1 FROM "DocumentObservation" o JOIN "DocumentExtraction" e ON e."id" = o."extractionId" JOIN "MedicalDocument" d ON d."id" = e."documentId" WHERE o."id" = t."observationId" AND d."userId" = $1)',
    omit: ['actorId'],
  },
  CyclePrediction: own(),
  Finding: own(),
  FindingEvidenceSet: own(),
  FindingEvidence: own(),
  FindingDeletionGeneration: own(),
  FindingInput: own(),
  FindingRulePin: {
    rows: 'EXISTS (SELECT 1 FROM "Finding" f WHERE f."id" = t."findingId" AND f."userId" = $1)',
    header: (columns) => [...columns, 'ruleKey', 'ruleVersion'],
    shape: `to_jsonb(t) || (SELECT jsonb_build_object('ruleKey', d."key", 'ruleVersion', v."number") FROM "RuleVersion" v JOIN "RuleDefinition" d ON d."id" = v."ruleDefinitionId" WHERE v."id" = t."ruleVersionId")`,
  },
  HealthConsent: own(['decidedById', 'legacyBackfill']),
  // Access she gave or received. Never who the other person is, nor their words about it.
  SharePermission: {
    rows: '(t."ownerId" = $1 OR t."recipientId" = $1)',
    header: (columns) => [...columns.filter((name) => !['ownerId', 'recipientId', 'legacyBackfill'].includes(name)), 'direction'],
    shape: `(to_jsonb(t) - ARRAY['ownerId', 'recipientId', 'legacyBackfill', CASE WHEN t."ownerId" = $1 THEN '' ELSE 'purposeDescription' END])
      || jsonb_build_object('direction', CASE WHEN t."ownerId" = $1 THEN 'GIVEN' ELSE 'RECEIVED' END)`,
  },
  // Her access history: what happened to her data and what she did. No names, ids of people, addresses or details; the
  // id of a record only when the record is hers.
  AuditEvent: {
    rows: '(t."subjectId" = $1 OR t."actorId" = $1)',
    header: () => ['id', 'occurredAt', 'action', 'resourceType', 'resourceId', 'by'],
    shape: `jsonb_build_object('id', t."id", 'occurredAt', t."occurredAt", 'action', t."action", 'resourceType', t."resourceType",
      'resourceId', CASE WHEN t."subjectId" = $1 THEN t."resourceId" END,
      'by', CASE WHEN t."actorId" = $1 THEN 'YOU' WHEN t."staffActorId" IS NOT NULL THEN 'FEMME_STAFF' WHEN t."actorId" IS NOT NULL THEN 'ANOTHER_USER' ELSE 'SYSTEM_OR_REMOVED_ACCOUNT' END)`,
  },
};

/** The tables of the "medications" export (DAT-006). */
export const MEDICATION_TABLES = ['Medication', 'MedicationSchedule', 'MedicationDoseLog', 'MedicationReaction', 'RecordRevision'] as const;
export const MEDICATION_REVISIONS = `t."userId" = $1 AND t."recordTable" IN ('Medication', 'MedicationSchedule', 'MedicationDoseLog', 'MedicationReaction')`;

/** Date fields stored with a precision (M2.8): `<name>On` is padded to a full date when only the month or year is known. */
export const PARTIAL_DATE_FIELDS = ['assessed', 'collected', 'diagnosed', 'document', 'ended', 'measured', 'menarche', 'occurred', 'onset', 'prescribed', 'reported', 'resolved', 'started'] as const;

/**
 * The replacements that stop a date known to the month or year being written as a day: a jsonb object to lay over
 * `source` (the row, or a stored earlier version of it). `source` appears a fixed number of times whatever the number of
 * date fields. Do not nest this around itself: the database expands such nesting without limit.
 */
export function neverPadded(source: string): string {
  const fields = PARTIAL_DATE_FIELDS.map((name) => `'${name}'`).join(', ');
  return `COALESCE((SELECT jsonb_object_agg(f || 'On', to_jsonb(left((${source})->>(f || 'On'), CASE (${source})->>(f || 'Precision') WHEN 'MONTH' THEN 7 ELSE 4 END)))
      FROM unnest(ARRAY[${fields}]) AS f
      WHERE (${source})->>(f || 'Precision') IN ('MONTH', 'YEAR') AND (${source})->>(f || 'On') IS NOT NULL), '{}'::jsonb)`;
}
