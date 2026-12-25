import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { ProvenanceKind } from './provenance.js';

/**
 * Health-record registry (M2.1, ADR-042): every database table is classified
 * here. Conformance tests compare this file with the live schema and the
 * source code, so a new table cannot ship without a decision about its
 * provenance, ownership, category, permission scope, time and units.
 */
export type HealthCategory =
  | 'CONDITION'
  | 'EVENT'
  | 'SYMPTOM'
  | 'REPRODUCTIVE'
  | 'MEDICATION'
  | 'MEASUREMENT'
  | 'LABORATORY'
  | 'DOCUMENT'
  | 'PROFILE'
  | 'ALLERGY'
  | 'FAMILY_HISTORY'
  | 'LIFESTYLE'
  | 'WELLBEING'
  | 'GOAL';

export interface HealthRecordEntry {
  role: 'HEALTH_RECORD';
  provenanceKind: ProvenanceKind;
  category: HealthCategory;
  /** Health domain the record belongs to (HDF-002). */
  domain: string;
  permissionScope: PermissionScope;
  /**
   * The record's own event time and whether the schema always has it.
   * `recordedAtField` is the fallback anchor when it is absent.
   */
  eventTime: { field: string; alwaysPresent: boolean };
  /** Always-present time the record was recorded or generated (fallback anchor). */
  recordedAtField: string;
  /** Quantitative fields and the column holding their unit (HDF-003). */
  quantities: Array<{
    value: string;
    unit: string | null;
    note?: string;
    /**
     * When there is no unit column, exactly one of these says what the number is (HDF-029). `fixedUnit`: every value is in
     * this registry unit (a duration such as an age in years is a quantity with a unit, never dimensionless).
     * `dimensionless`: a count or a probability, which has no unit.
     */
    fixedUnit?: string;
    dimensionless?: 'COUNT' | 'PROBABILITY';
    /**
     * The unit registry kind this unit column holds (M2.3): a quantity kind from the registry, `BY_TYPE` when the record's
     * type decides it (measurements), or `ANY` when the unit is free text read against the whole registry (laboratory results).
     */
    unitKind?: string;
    /** The columns that hold the registry reading of the unit text (never replacing it). */
    coding?: { codeColumn: string; mappingColumn: string };
  }>;
  /** Files allowed to create or update this table (HDF-060/062). */
  writers: string[];
  /**
   * Correction policy (M2.2, ADR-043). Editable tables carry the revision
   * columns and triggers and are addressed by `routeKey` in
   * `GET /health/records/:routeKey/:id/revisions`; the others say why they
   * are not corrected in place.
   */
  correction: { editable: true; routeKey: string } | { editable: false; reason: string };
  /**
   * Owner-only data (plan §5.1): never readable through a share or a
   * break-glass grant, whatever scopes they hold. Readers such as the
   * revision history refuse every actor but the owner before access
   * control is consulted. Must match the section definitions (conformance test).
   */
  ownerOnly?: true;
  /**
   * Extra scopes a stored row requires when `column` is set (plan §5.1, §5.2):
   * every reader of such a row needs `permissionScope` AND `extraScopes`,
   * derived from stored data, never from the request. Revision history needs
   * them when the row or any of its snapshots sets `column` (amendment 5).
   */
  rowScopes?: { column: string; extraScopes: readonly PermissionScope[] };
}

export type TableEntry =
  | HealthRecordEntry
  | { role: 'EXTRACTION_EVIDENCE'; note: string; writers: string[] }
  | { role: 'REVISION_HISTORY'; note: string }
  /** M1.5 (ADR-048): unreviewed legacy data; owner-only; read only by `readers`. */
  | { role: 'LEGACY_UNREVIEWED'; note: string; readers: string[] }
  /**
   * M1.6 (plan §5, D8): her own personal context (onboarding choices). Not a
   * health record, but it reveals health context: owner-only, never shared
   * (no permission scope), read only by `readers`.
   */
  | { role: 'OWNER_CONTEXT'; note: string; readers: string[] }
  /**
   * M7.1 (plan §3.1, §5): derived, system-generated findings about her records. Health
   * data, but not a health record: never corrected by her (a correction of a source record
   * makes the finding stale and recalculation supersedes it), owner-only, never shared,
   * read and written only by `readers`. Included in her export and her deletion.
   */
  | { role: 'DERIVED_FINDING'; note: string; readers: string[] }
  | { role: 'PROFILE'; deferredTo: 'M1.5'; note: string }
  | { role: 'NON_HEALTH'; note: string };

const MEDICATIONS_SERVICE = 'src/modules/medications/medications.service.ts';

/** M7.1: the only files that may touch the findings tables (plan §3.1). */
const FINDING_WRITER = 'src/modules/findings/finding-writer.service.ts';
const FINDING_READS = 'src/modules/findings/findings-read.service.ts';
const FINDING_RECALCULATION = 'src/modules/findings/recalculation.service.ts';
const FINDING_DATA_RIGHTS = 'src/modules/findings/findings-data-rights.service.ts';
const FINDING_DELETION = 'src/modules/data-rights/deletion/finding-deletion.service.ts';
const LOGGING_REMINDERS = 'src/modules/logging-reminders/logging-reminders.service.ts';
/** M2.7: her export reads every table of hers, findings included. */
const EXPORT_READS = 'src/modules/data-rights/export/export-tables.ts';
/** M2.7: erasure reads her finding ids so that queued jobs about them can be purged. */
const ERASURE_READS = 'src/modules/data-rights/deletion/erasure.service.ts';
const FINDING_METRICS = 'src/modules/findings/intelligence-metrics.service.ts';
const FINDING_REQUESTS = 'src/modules/findings/analysis-request.service.ts';
const FINDING_PREDICTIONS = 'src/modules/cycle-predictions/cycle-predictions.service.ts';
/** M7.3: her pattern findings are read by the patterns service. */
const FINDING_PATTERNS = 'src/modules/cycle-analytics/cycle-patterns.service.ts';
/** M7.3: the calendar reads the findings behind her current and stale estimates. */
const FINDING_CALENDAR = 'src/modules/cycle-calendar/cycle-calendar.service.ts';
/** M1.6: the only files that may read onboarding choices (plan §5, D8). */
const ONBOARDING = 'src/modules/onboarding/onboarding.service.ts';
const PERSONALISATION = 'src/modules/personalisation/personalisation.service.ts';
/** M14.5: the one shared read of what she chose or accepted (never counts), for the home, FEMME AI, voice and education. */
const EXPERIENCE = 'src/modules/experience/experience-context.service.ts';
const OUTCOMES = 'src/modules/personalisation/outcomes.service.ts';
const EVALUATION = 'src/modules/personalisation/evaluation.service.ts';
const REPORTS_SERVICE = 'src/modules/reports/reports.service.ts';
const PROACTIVE_STORE = 'src/modules/proactive/proactive-store.ts';
const BEHAVIOUR = 'src/modules/behaviour/behaviour.service.ts';
const EXPERIENCE_STORE = 'src/modules/experience/preference-store.service.ts';
const MODULE_SELECTION = 'src/modules/onboarding/module-selection.service.ts';
const DUPLICATES = 'src/modules/duplicates/duplicates.service.ts';
const REMINDERS = 'src/modules/medication-reminders/medication-reminders.service.ts';
const REMINDER_PLANNER = 'src/modules/medication-reminders/reminder-planner.service.ts';
const REMINDER_SENDER = 'src/modules/medication-reminders/reminder-sender.service.ts';
const REMINDER_MISSED = 'src/modules/medication-reminders/reminder-missed.service.ts';
const CHECK_INS = 'src/modules/check-ins/check-in-schedules.service.ts';
const CHECK_IN_PLANNER = 'src/modules/check-ins/check-in-planner.service.ts';
const CHECK_IN_SENDER = 'src/modules/check-ins/check-in-sender.service.ts';
const CHECK_IN_RESPONSES = 'src/modules/check-ins/check-in-responses.service.ts';
const CHECK_IN_FOLLOW_UPS = 'src/modules/check-ins/check-in-follow-ups.service.ts';
const CHECK_IN_INACTIVITY = 'src/modules/check-ins/check-in-inactivity.service.ts';
const DOCUMENT_TAGS = 'src/modules/medical-documents/tags/document-tags.service.ts';

export const TABLE_REGISTRY: Record<string, TableEntry> = {
  MedicalCondition: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'CONDITION',
    domain: 'conditions',
    permissionScope: 'CONDITIONS',
    eventTime: { field: 'diagnosedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/medical-conditions/medical-conditions.service.ts'],
    correction: { editable: true, routeKey: 'conditions' },
  },
  HealthEvent: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'EVENT',
    domain: 'general',
    permissionScope: 'HEALTH_TIMELINE',
    // Gynaecological/obstetric events: HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH (D4).
    rowScopes: { column: 'category', extraScopes: ['REPRODUCTIVE_HEALTH'] },
    // occurredAt holds the instant only for DATETIME; the event time is the
    // partial date occurredOn/occurredPrecision (M1.5 stage C, plan §4.3).
    eventTime: { field: 'occurredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/health-events/health-events.service.ts'],
    correction: { editable: true, routeKey: 'events' },
  },
  SymptomEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'SYMPTOM',
    domain: 'symptoms',
    permissionScope: 'SYMPTOMS',
    // A start is always stated, but may be a period or UNKNOWN (M2.8), so the instant is not always present.
    eventTime: { field: 'startedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/symptom-entries/symptom-entries.service.ts'],
    correction: { editable: true, routeKey: 'symptoms' },
  },
  // M10.1: shared only with an explicit LIFESTYLE share; never a findings, analytics or AI input (ADR-050).
  SleepEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'LIFESTYLE',
    domain: 'sleep',
    permissionScope: 'LIFESTYLE',
    // A start is always stated, but may be a period or UNKNOWN, so the instant is not always present.
    eventTime: { field: 'startedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'durationMinutes', unit: null, fixedUnit: 'min' }],
    writers: ['src/modules/wellbeing/sleep-entries.service.ts'],
    correction: { editable: true, routeKey: 'sleep' },
  },
  // M10.1: shared only with an explicit LIFESTYLE share; never a findings, analytics or AI input (ADR-050).
  ActivityEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'LIFESTYLE',
    domain: 'activity',
    permissionScope: 'LIFESTYLE',
    // A start is always stated, but may be a period or UNKNOWN, so the instant is not always present.
    eventTime: { field: 'startedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'durationMinutes', unit: null, fixedUnit: 'min' }, { value: 'steps', unit: null, dimensionless: 'COUNT' }],
    writers: ['src/modules/wellbeing/activity-entries.service.ts'],
    correction: { editable: true, routeKey: 'activities' },
  },
  FoodEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'LIFESTYLE',
    domain: 'nutrition',
    permissionScope: 'LIFESTYLE',
    // A time is always stated, but may be a period or UNKNOWN, so the instant is not always present.
    eventTime: { field: 'occurredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/wellbeing/food-entries.service.ts'],
    correction: { editable: true, routeKey: 'food' },
  },
  HydrationEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'LIFESTYLE',
    domain: 'hydration',
    permissionScope: 'LIFESTYLE',
    // A time is always stated, but may be a period or UNKNOWN, so the instant is not always present.
    eventTime: { field: 'occurredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'amount', unit: 'unit', unitKind: 'VOLUME', coding: { codeColumn: 'unitCode', mappingColumn: 'unitMapping' } }],
    writers: ['src/modules/wellbeing/hydration-entries.service.ts'],
    correction: { editable: true, routeKey: 'hydration' },
  },
  WellbeingCheckIn: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'WELLBEING',
    domain: 'wellbeing',
    permissionScope: 'WELLBEING',
    eventTime: { field: 'occurredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/wellbeing/check-ins.service.ts'],
    correction: { editable: true, routeKey: 'check-ins' },
  },
  // M10.1 (D6): the private journal. The scope field only names the kind of data: `ownerOnly` refuses every other
  // account before any share or grant is considered, and it is not a finding input.
  JournalEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'WELLBEING',
    domain: 'journal',
    permissionScope: 'WELLBEING',
    ownerOnly: true,
    eventTime: { field: 'occurredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/wellbeing/journal.service.ts'],
    correction: { editable: true, routeKey: 'journal' },
  },
  // M7.4: daily intensity. Not a finding input (not in the staleness lists): no analysis may read it yet.
  // M7.5: her conception records. Owner only; on no share, timeline or analysis (D3, D6).
  TryingPeriod: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'cycle-reproductive',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'startedOn', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/fertility/fertility-records.service.ts'],
    correction: { editable: true, routeKey: 'trying-periods' },
  },
  // M12.2: the basis she gave for dating a pregnancy. Owner only; nothing infers it and no analysis reads it.
  PregnancyDating: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'pregnancy',
    permissionScope: 'PREGNANCY',
    ownerOnly: true,
    eventTime: { field: 'basisDate', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pregnancy-dating/pregnancy-dating.service.ts'],
    correction: { editable: true, routeKey: 'pregnancy-dating' },
  },
  // M12.2: a photograph she keeps in a pregnancy. Owner only; the file is in private encrypted storage; on no timeline and no analysis.
  PregnancyPhoto: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'pregnancy',
    permissionScope: 'PREGNANCY',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pregnancy-dating/pregnancy-photos.service.ts'],
    correction: { editable: true, routeKey: 'pregnancy-photos' },
  },
  // M12.2: how her body is changing, noted by her in a pregnancy. Owner only; on no timeline and no analysis.
  PregnancyBodyChange: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'pregnancy',
    permissionScope: 'PREGNANCY',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pregnancy-dating/pregnancy-body-changes.service.ts'],
    correction: { editable: true, routeKey: 'pregnancy-body-changes' },
  },
  // M12.2: a milestone she noted in a pregnancy. Owner only; on her own timeline with a neutral heading.
  PregnancyMilestone: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'pregnancy',
    permissionScope: 'PREGNANCY',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pregnancy-dating/pregnancy-milestones.service.ts'],
    correction: { editable: true, routeKey: 'pregnancy-milestones' },
  },
  // H3 stage A: appointments, movement sessions, contractions and checklist or birth-plan lines. Owner only.
  Appointment: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [],
    writers: ['src/modules/pregnancy-tools/appointments.service.ts'], correction: { editable: true, routeKey: 'appointments' },
  },
  MovementSession: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'startedAt', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [],
    writers: ['src/modules/pregnancy-tools/movement-sessions.service.ts'], correction: { editable: false, reason: 'A timed session posted once it is over: she deletes it and counts again, so no earlier count is kept (H3).' },
  },
  FeedingEntry: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [{ value: 'durationMinutes', unit: null, fixedUnit: 'min' }],
    writers: ['src/modules/postpartum/feeding.service.ts'], correction: { editable: false, reason: 'A feed posted once it is over: she deletes it and adds it again, so no earlier entry is kept (H3).' },
  },
  Contraction: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'startedAt', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [],
    writers: ['src/modules/pregnancy-tools/contractions.service.ts'], correction: { editable: false, reason: 'A timed contraction posted once it is over: she deletes it and times again (H3).' },
  },
  PlanItem: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [],
    writers: ['src/modules/pregnancy-tools/plan-items.service.ts'], correction: { editable: true, routeKey: 'plan-items' },
  },
  // H4 stage A (M9.6): her own notes about an appointment. Owner only; her words, never read by an analysis.
  AppointmentNote: {
    role: 'HEALTH_RECORD', provenanceKind: 'RECORD', category: 'REPRODUCTIVE', domain: 'pregnancy', permissionScope: 'PREGNANCY', ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true }, recordedAtField: 'createdAt', quantities: [],
    writers: ['src/modules/appointments/appointment-notes.service.ts'], correction: { editable: true, routeKey: 'appointment-notes' },
  },
  // M12.1: the stage she confirmed. Owner only; no analysis reads it and nothing infers it.
  LifeStageEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'cycle-reproductive',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'effectiveOn', alwaysPresent: false },
    recordedAtField: 'confirmedAt',
    quantities: [],
    writers: ['src/modules/life-stage/life-stage.service.ts'],
    correction: { editable: true, routeKey: 'life-stage' },
  },
  PregnancyTest: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'cycle-reproductive',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/fertility/fertility-records.service.ts'],
    correction: { editable: true, routeKey: 'pregnancy-tests' },
  },
  AttemptDay: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'cycle-reproductive',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/fertility/fertility-records.service.ts'],
    correction: { editable: false, reason: 'A date and nothing else (D6): she deletes it and adds another, so no earlier date is kept.' },
  },
  // M13.1 stage B: her AI choices and conversations. Health content, owner only, never shared, on no timeline, read by no analysis.
  AiSetting: { role: 'OWNER_CONTEXT', note: 'How long her AI conversations are kept (M13.1, D3).', readers: ['src/modules/ai-platform/ai-settings.service.ts', 'src/modules/ai-platform/ai-retention.service.ts', 'src/modules/ai-platform/ai-conversations.service.ts'] },
  AiConversation: { role: 'OWNER_CONTEXT', note: 'Her conversations with FEMME AI (M13.1): health content, owner only.', readers: ['src/modules/ai-orchestrator/ai-trace.service.ts', 'src/modules/ai-platform/ai-conversations.service.ts', 'src/modules/ai-platform/ai-gateway.service.ts', 'src/modules/ai-platform/ai-retention.service.ts'] },
  AiMemoryItem: { role: 'OWNER_CONTEXT', note: 'What she asked FEMME AI to remember (M13.1): preferences and context, never health details; owner only.', readers: ['src/modules/ai-platform/ai-memory.service.ts'] },
  AiVendorRequest: { role: 'NON_HEALTH', note: 'Pointers to requests held by an AI provider that keeps data, so their deletion can be asked for (M13.1, DAT-026). Holds no content and none of her information.' },
  AiTrace: { role: 'OWNER_CONTEXT', note: 'What the FEMME AI orchestrator did for one request: steps, kinds used and left out, references and rule versions, and what the safety pipeline did (screen result, answer source, guard reasons: codes and counts); never the question, the answer or any text (M13.2 D12, M13.3 D9).', readers: ['src/modules/ai-orchestrator/ai-trace.service.ts', 'src/modules/ai-platform/ai-retention.service.ts'] },
  AiMessageFeedback: { role: 'OWNER_CONTEXT', note: 'What she said about one of FEMME AI\'s answers: a code, never text (M13.4, D14). Owner only; staff see counts and the ids of answers she called unsafe.', readers: ['src/modules/ai-assistant/ai-feedback.service.ts', EVALUATION] },
  AiActionToken: { role: 'NON_HEALTH', note: 'The confirmation that lets one action FEMME AI prepared run (M13.6): a credential, stored only as a hash, bound to her, one draft at one revision and its exact content, single use, five minutes. Not a health record; never shown, exported or given to a model.' },
  AiRecordDraft: { role: 'OWNER_CONTEXT', note: 'What FEMME AI prepared from her own words for her to confirm (M13.5): not a health record, on no timeline, share, analysis or AI context. It becomes a record only when she confirms it, through the service the form uses. Owner only; expires after 24 hours. (M13.6: the token service reads a draft to issue a confirmation token for it, to her own request only.)', readers: ['src/modules/ai-logging/ai-action-tokens.service.ts', 'src/modules/ai-logging/ai-drafts.service.ts'] },
  AiMessage: { role: 'OWNER_CONTEXT', note: 'The messages in her AI conversations (M13.1): append only, owner only. An answer carries the id of the question it answers, the trace that made it and its source (M13.4).', readers: ['src/modules/ai-platform/ai-conversations.service.ts'] },
  FertilityLogSetting: { role: 'OWNER_CONTEXT', note: 'Whether she turned the attempts log on (M7.5, D6).', readers: ['src/modules/fertility/fertility-records.service.ts'] },
  FertilityDocument: { role: 'OWNER_CONTEXT', note: 'Documents she linked to the fertility journey, and which are her partner\'s (M7.5, D4).', readers: ['src/modules/fertility/fertility-records.service.ts', 'src/modules/fertility/partner-documents.ts'] },
  // M10.8: private daily entries. Owner only; on no share, timeline or analysis (D4).
  PmddDay: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'WELLBEING',
    domain: 'wellbeing',
    permissionScope: 'WELLBEING',
    ownerOnly: true,
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pmdd/pmdd-days.service.ts'],
    correction: { editable: true, routeKey: 'pmdd-days' },
  },
  BleedingDay: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'menstrual-cycle',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'day', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/bleeding-days/bleeding-days.service.ts'],
    correction: { editable: true, routeKey: 'bleeding-days' },
  },
  CycleRecord: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'menstrual-cycle',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'periodStart', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/cycle-records/cycle-records.service.ts'],
    correction: { editable: true, routeKey: 'cycles' },
  },
  ReproductiveObservation: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'fertility-signs',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'observedOn', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [
      {
        value: 'numericValue',
        unit: 'temperatureUnit',
        unitKind: 'TEMPERATURE',
        note: 'Unit is required by validation for temperature observations only; other numeric types are unitless today. The unit is an enum, so it needs no coding columns; its display in her preferred unit is computed (M2.3).',
      },
    ],
    writers: ['src/modules/reproductive-observations/reproductive-observations.service.ts'],
    correction: { editable: true, routeKey: 'reproductive-observations' },
  },
  CyclePrediction: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'PREDICTION',
    category: 'REPRODUCTIVE',
    domain: 'menstrual-cycle',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'predictedDate', alwaysPresent: true },
    recordedAtField: 'generatedAt',
    quantities: [{ value: 'confidence', unit: null, dimensionless: 'PROBABILITY', note: 'Probability between 0 and 1.' }],
    writers: [
      'src/modules/cycle-predictions/cycle-predictions.service.ts',
      // M7.2: the projection of a finding, written in the finding's transaction (REP-039).
      'src/modules/reproductive-analysis/cycle-prediction.analysis.ts',
      'src/modules/reproductive-analysis/fertility-estimate.analysis.ts',
    ],
    correction: {
      editable: false,
      reason: 'Generated by the system from cycle records; recalculated, never edited (ADR-041).',
    },
  },
  Medication: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    eventTime: { field: 'startedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [
      {
        value: 'doseAmount',
        unit: 'doseUnitCode',
        unitKind: 'ANY',
        note: 'The structured dose (M2.3): an exact decimal and a registry unit of a kind that can measure a dose; the legacy dosage and dosageUnit text is derived from it (D7).',
      },
    ],
    writers: [MEDICATIONS_SERVICE],
    correction: { editable: true, routeKey: 'medications' },
  },
  MedicationSchedule: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    eventTime: { field: 'startsAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'intervalDays', unit: null, fixedUnit: 'd', note: 'Days between doses of an every-N-days schedule: a duration.' }],
    writers: ['src/modules/medications/medication-schedules.service.ts'],
    correction: { editable: true, routeKey: 'medication-schedules' },
  },
  // M10.3: attached to one headache of hers; its date and severity are the headache's. Read by the monthly summary.
  MigraineEpisode: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'SYMPTOM',
    domain: 'symptoms',
    permissionScope: 'SYMPTOMS',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/migraine/migraine-episodes.service.ts'],
    correction: { editable: true, routeKey: 'migraine-episodes' },
  },
  // M10.3: her answer about a dose. Not a finding input: no analysis may total whether something helped (MED-053).
  MigraineEpisodeMedicine: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/migraine/migraine-medicines.service.ts'],
    correction: { editable: true, routeKey: 'migraine-medicines' },
  },
  // M10.4: attached to one skin or hair symptom of hers; its severity and dates are the symptom's. No analysis reads it.
  SkinHairDetail: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'SYMPTOM',
    domain: 'symptoms',
    permissionScope: 'SYMPTOMS',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pcos/skin-hair.service.ts'],
    correction: { editable: true, routeKey: 'skin-hair' },
  },
  // M10.6/M10.7: owner only, so no symptom share reads pain with sex, bowels or urine (D3). No analysis reads it yet.
  PainDetail: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'SYMPTOM',
    domain: 'symptoms',
    permissionScope: 'SYMPTOMS',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pain/pain-details.service.ts'],
    correction: { editable: true, routeKey: 'pain-details' },
  },
  // M10.6/M10.7: her answer about a dose; never totalled (D5).
  PainDetailMedicine: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pain/pain-medicines.service.ts'],
    correction: { editable: true, routeKey: 'pain-medicines' },
  },
  MedicationDoseLog: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    eventTime: { field: 'takenAt', alwaysPresent: false },
    recordedAtField: 'recordedAt',
    quantities: [
      {
        value: 'reportedDoseAmount',
        unit: 'reportedDoseUnitCode',
        unitKind: 'ANY',
        note: 'The dose she reports having taken (M2.3, MED-020); only for a TAKEN dose.',
      },
    ],
    writers: ['src/modules/medications/medication-doses.service.ts'],
    correction: { editable: true, routeKey: 'medication-doses' },
  },
  MedicationReaction: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEDICATION',
    domain: 'medications',
    permissionScope: 'MEDICATIONS',
    // A start is always stated, but may be a period or UNKNOWN (M2.8), so the instant is not always present.
    eventTime: { field: 'startedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/medications/medication-reactions.service.ts'],
    correction: { editable: true, routeKey: 'medication-reactions' },
  },
  Measurement: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'MEASUREMENT',
    domain: 'vitals',
    permissionScope: 'MEASUREMENTS',
    // A time is always stated, but may be a period or UNKNOWN (M2.8), so the instant is not always present.
    eventTime: { field: 'measuredAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'value', unit: 'unit', unitKind: 'BY_TYPE', coding: { codeColumn: 'unitCode', mappingColumn: 'unitMapping' } }],
    writers: ['src/modules/measurements/measurements.service.ts'],
    correction: { editable: true, routeKey: 'measurements' },
  },
  LaboratoryResult: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'LAB_RESULT',
    category: 'LABORATORY',
    domain: 'laboratory',
    permissionScope: 'LAB_RESULTS',
    eventTime: { field: 'collectedAt', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [
      {
        value: 'value',
        unit: 'unit',
        unitKind: 'ANY',
        coding: { codeColumn: 'unitCode', mappingColumn: 'unitMapping' },
        note: 'Unit optional (some results are dimensionless). An unknown unit is kept as reported and flagged UNMAPPED, never refused (M2.3, D3).',
      },
    ],
    writers: [
      'src/modules/medical-documents/medical-documents.service.ts',
      'src/modules/laboratory-results/laboratory-results.service.ts',
    ],
    correction: { editable: true, routeKey: 'laboratory-results' },
  },
  MedicalDocument: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'DOCUMENT',
    category: 'DOCUMENT',
    domain: 'documents',
    permissionScope: 'MEDICAL_DOCUMENTS',
    eventTime: { field: 'documentDate', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: [
      'src/modules/medical-documents/medical-documents.service.ts',
      'src/modules/document-processing/document-processing.service.ts',
      'src/modules/document-processing/document-extraction.processor.ts',
      'src/modules/document-processing/document-outbox-dispatcher.service.ts',
    ],
    correction: {
      editable: false,
      reason: 'Uploaded evidence: the file is immutable and status changes are processing or archive lifecycle, not corrections; deletion and retention are M2.7 (HDF-013 parent).',
    },
  },

  DocumentExtraction: {
    role: 'EXTRACTION_EVIDENCE',
    note: 'Processing run over a document; its values are evidence until she confirms them.',
    writers: [
      'src/modules/document-processing/document-processing.service.ts',
      'src/modules/document-processing/document-extraction.processor.ts',
      'src/modules/document-processing/document-outbox-dispatcher.service.ts',
      'src/modules/medical-documents/medical-documents.service.ts',
    ],
  },
  DocumentObservation: {
    role: 'EXTRACTION_EVIDENCE',
    note: 'Extracted value with original and reviewed fields; review state is not health-record verification. FEMME AI reads its structured values only, through src/modules/ai-documents/ai-document-reader.service.ts, and only for the kind she turns on separately (M13.4 D20); never the evidence text.',
    writers: [
      'src/modules/document-processing/document-extraction.processor.ts',
      'src/modules/medical-documents/medical-documents.service.ts',
    ],
  },
  DocumentConditionMention: {
    role: 'EXTRACTION_EVIDENCE',
    note: 'A condition a document states in words, and her answer (M5.7). Evidence, never a record until her yes creates one.',
    writers: ['src/modules/document-processing/document-extraction.processor.ts', 'src/modules/condition-mentions/condition-mentions.service.ts'],
  },
  ConditionPromptRefusal: { role: 'OWNER_CONTEXT', note: 'Conditions she said no to being asked about (M5.7 D7).', readers: ['src/modules/condition-mentions/condition-mentions.service.ts'] },
  DocumentObservationReview: {
    role: 'EXTRACTION_EVIDENCE',
    note: 'Append-only review history of extracted values.',
    writers: ['src/modules/medical-documents/medical-documents.service.ts'],
  },

  RecordRevision: {
    role: 'REVISION_HISTORY',
    note: 'Prior states of editable health records (ADR-043). Written only by database triggers, immutable, removed with its record; read with the record\'s permission scope.',
  },

  HealthProfile: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'PROFILE',
    domain: 'identity',
    permissionScope: 'PROFILE',
    // Identity has no event time of its own; the record's creation anchors it.
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/health-profile/health-profile.service.ts'],
    correction: { editable: true, routeKey: 'profile' },
  },
  ReproductiveHistory: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'reproductive-history',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'menarcheAgeYears', unit: null, fixedUnit: 'a', note: 'Age in whole years: a duration.' }, { value: 'usualCycleLengthDays', unit: null, fixedUnit: 'd', note: 'Her own statement in whole days: a duration.' }],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'reproductive-history' },
  },
  Pregnancy: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'pregnancy',
    permissionScope: 'PREGNANCY',
    eventTime: { field: 'startedOn', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [
      { value: 'plurality', unit: null, dimensionless: 'COUNT', note: 'Number of babies.' },
      { value: 'gestationWeeksAtEnd', unit: null, fixedUnit: 'wk', note: 'Completed weeks of gestation: a duration.' },
    ],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'pregnancies' },
  },
  ContraceptionPeriod: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'contraception',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    eventTime: { field: 'startedOn', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'contraception' },
  },
  Allergy: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'ALLERGY',
    domain: 'allergies',
    permissionScope: 'ALLERGIES',
    eventTime: { field: 'onsetOn', alwaysPresent: false },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'allergies' },
  },
  FamilyHistoryEntry: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'FAMILY_HISTORY',
    domain: 'family-history',
    permissionScope: 'FAMILY_HISTORY',
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'onsetAgeYears', unit: null, fixedUnit: 'a', note: 'Age of the relative at onset: a duration.' }],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'family-history' },
  },
  LifestyleProfile: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'LIFESTYLE',
    domain: 'lifestyle',
    permissionScope: 'LIFESTYLE',
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [{ value: 'typicalSleepHours', unit: null, fixedUnit: 'h', note: 'Hours per night, half-hour steps: a duration.' }],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'lifestyle' },
  },
  HealthGoal: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'GOAL',
    domain: 'goals',
    permissionScope: 'PROFILE',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: true, routeKey: 'goals' },
  },
  ProfileSectionAssertion: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'PROFILE',
    domain: 'section-assertions',
    permissionScope: 'PROFILE',
    eventTime: { field: 'assertedAt', alwaysPresent: true },
    recordedAtField: 'assertedAt',
    quantities: [],
    writers: ['src/modules/health-profile/sections/profile-sections.service.ts'],
    correction: { editable: false, reason: 'Append-only: a section assertion is never edited, only superseded once (plan §3.8); its history is the superseded rows.' },
  },
  UserPreferences: { role: 'NON_HEALTH', note: 'Her settings (timezone, language, units, interaction); owner-only (ADR-049).' },
  NotificationPreference: { role: 'NON_HEALTH', note: 'Notification settings per category and channel; owner-only (ADR-049).' },
  KnownDevice: { role: 'NON_HEALTH', note: 'Hashes of recent sign-in signatures (M8.1, D6).' },
  NotificationSettings: { role: 'NON_HEALTH', note: 'Quiet hours and daily limit; owner-only (M8.1).' },
  NotificationCategoryControl: { role: 'NON_HEALTH', note: 'Paused and snoozed categories; owner-only (M8.1).' },
  Notification: { role: 'NON_HEALTH', note: 'Notifications to her: type code, ids and times, no content (M8.1).' },
  NotificationDelivery: { role: 'NON_HEALTH', note: 'Delivery state per channel (M8.1).' },
  SafetyNotice: { role: 'NON_HEALTH', note: 'Which safety rule matched which record: codes and ids, no record content; removed with its record (M3.4, D6).' },
  ProfileLegacyData: {
    role: 'LEGACY_UNREVIEWED',
    note: 'Unreviewed legacy profile JSON, preserved by value and hash; owner-only, never a health record, never shared or AI-visible (ADR-048).',
    readers: ['src/modules/health-profile/legacy-data.service.ts'],
  },

  User: { role: 'NON_HEALTH', note: 'Patient identity and account state.' },
  // M2.7: data-rights bookkeeping. No health content in any of them.
  AccountReactivationToken: { role: 'NON_HEALTH', note: 'Single-use reactivation link (hash only).' },
  ExportRequest: { role: 'NON_HEALTH', note: 'An export she asked for: status, scope, artefact reference and expiry.' },
  DeletionRequest: { role: 'NON_HEALTH', note: 'Erasure ledger; a hash of the id once completed.' },
  LegalHold: { role: 'NON_HEALTH', note: 'Staff-placed hold on one account, with a reason.' },
  RetentionRun: { role: 'NON_HEALTH', note: 'Purge run counts.' },
  ConsentEvidence: { role: 'NON_HEALTH', note: 'Pseudonymised consent decisions kept after erasure (DD-056).' },
  AuthSession: { role: 'NON_HEALTH', note: 'Authentication session.' },
  IdempotencyRecord: { role: 'NON_HEALTH', note: 'Idempotency claim: hashes and the created record ID only (M2.6, ADR-054).' },
  EvidenceSource: { role: 'NON_HEALTH', note: 'Governed evidence-source registry; no patient data (M3.1, GOV-021).' },
  ContentItem: { role: 'NON_HEALTH', note: 'Governed content identity: class, domain, specialty; no patient data (M3.1, GOV-020).' },
  ContentVersion: { role: 'NON_HEALTH', note: 'Governed content version with review metadata; no patient data (M3.1, GOV-022).' },
  ContentVersionEvidence: { role: 'NON_HEALTH', note: 'Evidence sources a content version cites (M3.1, GOV-021).' },
  ContentVersionRule: { role: 'NON_HEALTH', note: 'Rule versions a content version relies on (M3.2, GOV-035).' },
  GovernanceReview: { role: 'NON_HEALTH', note: 'Periodic governance reviews recorded by staff (M3.2, GOV-042). No patient data.' },
  GovernanceDigest: { role: 'NON_HEALTH', note: 'Weekly review reminders, counts only (M3.2, GOV-041).' },
  ContentReview: { role: 'NON_HEALTH', note: 'Staff review decisions and comments on content (M3.2, GOV-011). No patient data.' },
  EvidenceSourceRevision: { role: 'NON_HEALTH', note: 'Earlier states of evidence sources (M3.2, R-35).' },
  RuleDefinition: { role: 'NON_HEALTH', note: 'Governed rule identity: key and kind; no patient data (M3.3, GOV-030).' },
  RuleVersion: { role: 'NON_HEALTH', note: 'Governed rule or relationship version with review metadata; no patient data (M3.3, GOV-030, CXI-045).' },
  RuleVersionEvidence: { role: 'NON_HEALTH', note: 'Evidence sources a rule version cites (M3.3, GOV-030).' },
  RuleUsage: { role: 'NON_HEALTH', note: 'Append-only index of which consumer is pinned to which rule version (M3.3, GOV-034).' },
  Finding: { role: 'DERIVED_FINDING', note: 'A derived result with its quality, limits and provenance (M7.1, INT-020).', readers: [FINDING_WRITER, FINDING_READS, FINDING_RECALCULATION, FINDING_DATA_RIGHTS, FINDING_METRICS, FINDING_REQUESTS, FINDING_PREDICTIONS, FINDING_PATTERNS, FINDING_CALENDAR, EXPORT_READS, ERASURE_READS, FINDING_DELETION, LOGGING_REMINDERS, 'src/modules/pattern-discovery/pattern-search.service.ts'] },
  FindingInput: { role: 'DERIVED_FINDING', note: 'The records a finding read (M7.1, INT-020).', readers: [FINDING_METRICS] },
  FindingEvidenceSet: { role: 'DERIVED_FINDING', note: 'That a finding\'s evidence was recorded, and as of when (M11.4).', readers: ['src/modules/findings/evidence/finding-evidence.service.ts', 'src/modules/findings/finding-writer.service.ts'] },
  FindingEvidence: { role: 'DERIVED_FINDING', note: 'What a finding counted and left out, identifiers and codes only (M11.4).', readers: ['src/modules/findings/evidence/finding-evidence.service.ts', 'src/modules/findings/finding-writer.service.ts'] },
  FindingRulePin: { role: 'DERIVED_FINDING', note: 'The rule versions a finding used (M7.1, CXI-046).', readers: [] },
  FindingDeletionGeneration: { role: 'DERIVED_FINDING', note: 'How often she deleted findings of an analysis, so a calculation started before writes nothing (M11.4).', readers: ['src/modules/findings/deletion-generation.ts', 'src/modules/data-rights/deletion/finding-deletion.service.ts'] },
  OutboxEvent: { role: 'NON_HEALTH', note: 'Generic transactional outbox; identifiers only, never health data (M7.1, TD-22).' },
  OnboardingState: { role: 'OWNER_CONTEXT', note: 'Her onboarding progress (M1.6).', readers: [ONBOARDING] },
  JourneySelection: { role: 'OWNER_CONTEXT', note: 'Journeys she chose, interested or enabled (M1.6, D1).', readers: [MODULE_SELECTION, ONBOARDING] },
  PreferenceEntry: { role: 'OWNER_CONTEXT', note: 'Her experience preferences (M14.1). Shapes the experience only; read by the shared experience context (M14.5) and the personalisation service, never by health or findings code.', readers: [EXPERIENCE, EXPERIENCE_STORE, PERSONALISATION, OUTCOMES, PROACTIVE_STORE] },
  PreferenceChange: { role: 'OWNER_CONTEXT', note: 'The last changes to each preference, for undo (M14.1).', readers: [EXPERIENCE_STORE, PERSONALISATION, OUTCOMES] },
  EngagementDay: { role: 'OWNER_CONTEXT', note: 'Daily counts of how she uses the app (M14.1, PAH-012): never evidence of a health state.', readers: [PERSONALISATION, EXPERIENCE_STORE, OUTCOMES] },
  BehaviourSetting: { role: 'OWNER_CONTEXT', note: 'The phone signals she switched on (M17.1).', readers: [BEHAVIOUR] },
  BehaviourDay: { role: 'OWNER_CONTEXT', note: 'Daily totals from her phone (M17.1): kept apart from every health record (BEH-048) and never evidence of a health state.', readers: [BEHAVIOUR] },
  AdaptationFeedback: { role: 'OWNER_CONTEXT', note: 'Her answer to "was this change helpful?" about one change to her experience (M14.3, INT-051): a code, never text and never a health record.', readers: [PERSONALISATION, OUTCOMES, EVALUATION, EXPERIENCE_STORE] },
  AdaptationOutcome: { role: 'OWNER_CONTEXT', note: 'What became of one change to her experience: counts and whole percentages, never a preference value (M14.3).', readers: [PERSONALISATION, EXPERIENCE_STORE, OUTCOMES, EVALUATION] },
  PersonalisationMetricDay: { role: 'NON_HEALTH', note: 'One aggregate number per day, key and metric for the evaluation of personalisation (M14.3): no woman is named and a group under five is never kept.' },
  ProactiveObservation: { role: 'OWNER_CONTEXT', note: 'Something FEMME noticed and offers to look at with her (M14.4): references, a template key and closed parameters, never a health value; the database refuses one with no support. Not a health record: on no timeline, share or finding.', readers: [PROACTIVE_STORE] },
  ProactiveKindStat: { role: 'OWNER_CONTEXT', note: 'What she did with each kind of proactive item, as counts (M14.4, D28): never read as evidence of a health state.', readers: [PROACTIVE_STORE] },
  ProactiveDecision: { role: 'OWNER_CONTEXT', note: 'Why the proactive engine said or held back something for her, as reason codes only (M14.4, D36).', readers: [PROACTIVE_STORE] },
  ReportDraft: { role: 'OWNER_CONTEXT', note: 'A doctor-ready report she is preparing (M9.3): her choices and a snapshot of what the report will say, deleted when it is rendered or after 7 days. Health data: hers alone, never shared by this table.', readers: [REPORTS_SERVICE] },
  ReportArtefact: { role: 'OWNER_CONTEXT', note: 'A report exactly as she approved it (M9.3, CLN-041): the facts about the file; the file itself is encrypted in private storage. Never changed once made.', readers: [REPORTS_SERVICE, ERASURE_READS] },
  ProactiveRun: { role: 'NON_HEALTH', note: 'One pass of the proactive scheduler, counts only; names no woman (M14.4, D25).' },
  PersonalisationControl: { role: 'OWNER_CONTEXT', note: 'Her pause switch for counting use (M14.1).', readers: [PERSONALISATION, EXPERIENCE_STORE, EVALUATION] },
  ModuleSelection: { role: 'OWNER_CONTEXT', note: 'Her module choices; experience-only (M1.6, D5).', readers: [MODULE_SELECTION] },
  OnboardingStepControl: { role: 'OWNER_CONTEXT', note: 'Skipped steps and her prompt controls (M1.6, D9).', readers: [ONBOARDING] },
  DocumentTag: { role: 'OWNER_CONTEXT', note: 'Her filing labels for documents: hers alone, not a health fact, drive nothing (M5.2, A1).', readers: [DOCUMENT_TAGS] },
  DocumentTagLink: { role: 'OWNER_CONTEXT', note: 'Which of her documents carry which of her labels (M5.2, A1).', readers: [DOCUMENT_TAGS] },
  DocumentEvent: { role: 'OWNER_CONTEXT', note: 'The history of each of her documents; event names, times and ids only (M5.5 stage C). Written only through document-events.ts.', readers: ['src/modules/medical-documents/document-events.ts', 'src/modules/medical-documents/medical-documents.service.ts'] },
  ExtractionCorrectionCount: { role: 'NON_HEALTH', note: 'Daily counts of reviewed values per pipeline version; no person, document or value (M5.5 stage C).' },
  MedicationReminderSetting: { role: 'OWNER_CONTEXT', note: 'Her reminder choice per medication; owner only (M8.2). The sender reads it only through a reminder.', readers: [REMINDERS, REMINDER_PLANNER, REMINDER_MISSED] },
  MedicationReminder: { role: 'OWNER_CONTEXT', note: 'Reminders planned from her schedules; times and ids only (M8.2).', readers: [REMINDERS, REMINDER_PLANNER, REMINDER_SENDER, REMINDER_MISSED] },
  LoggingReminder: { role: 'OWNER_CONTEXT', note: 'Reminders she turned on to log what a finding still needs (M11.5).', readers: ['src/modules/logging-reminders/logging-reminders.service.ts'] },
  PeriodsStoppedStatement: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'menstrual-cycle',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'lastPeriodOn', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pattern-discovery/periods-stopped.service.ts'],
    correction: { editable: false, reason: 'A statement she restates or withdraws (M11.6 amendment 1): the last one stands, and it is read by nothing but her pattern search.' },
  },
  NoHormonalMedicinesStatement: {
    role: 'HEALTH_RECORD',
    provenanceKind: 'RECORD',
    category: 'REPRODUCTIVE',
    domain: 'menstrual-cycle',
    permissionScope: 'REPRODUCTIVE_HEALTH',
    ownerOnly: true,
    eventTime: { field: 'createdAt', alwaysPresent: true },
    recordedAtField: 'createdAt',
    quantities: [],
    writers: ['src/modules/pattern-discovery/no-hormonal-medicines.service.ts'],
    correction: { editable: false, reason: 'A statement she makes or withdraws (M11.6 amendment 3): that she does not use hormonal medicines. Read by nothing but her pattern search.' },
  },
  PatternSearchSetting: { role: 'OWNER_CONTEXT', note: 'Whether she turned the pattern search on (M11.6, D7).', readers: ['src/modules/pattern-discovery/pattern-search.service.ts', 'src/modules/pattern-discovery/discovery-finding.analysis.ts', 'src/modules/findings/findings-api.service.ts'] },
  CheckInSchedule: { role: 'OWNER_CONTEXT', note: 'Her check-in and tracking-reminder schedules; written only by her own request (M8.3, D5).', readers: [CHECK_INS, CHECK_IN_PLANNER, CHECK_IN_INACTIVITY] },
  CheckInOccurrence: { role: 'OWNER_CONTEXT', note: 'Occurrences planned from her check-in schedules; times and ids only (M8.3).', readers: [CHECK_INS, CHECK_IN_PLANNER, CHECK_IN_SENDER, CHECK_IN_RESPONSES, CHECK_IN_INACTIVITY] },
  CheckInPreference: { role: 'OWNER_CONTEXT', note: 'Her choices for check-in follow-ups (M8.3).', readers: [CHECK_INS, CHECK_IN_FOLLOW_UPS, CHECK_IN_INACTIVITY] },
  LabFollowUpReminder: { role: 'OWNER_CONTEXT', note: 'The reminder she asked for after reviewing a document; ids and times only (M8.3 stage D).', readers: [CHECK_INS, CHECK_IN_FOLLOW_UPS] },
  MedicationReminderPreference: { role: 'OWNER_CONTEXT', note: 'Her choices for all medication reminders (M8.2).', readers: [REMINDERS, REMINDER_SENDER] },
  DuplicateDecision: { role: 'OWNER_CONTEXT', note: 'Her decisions about possible duplicates, ids only; in her export and deletion (M2.4).', readers: [DUPLICATES] },
  EmailVerificationToken: { role: 'NON_HEALTH', note: 'Account security token.' },
  PasswordResetToken: { role: 'NON_HEALTH', note: 'Account security token.' },
  MfaTotpFactor: { role: 'NON_HEALTH', note: 'Account security factor.' },
  MfaRecoveryCode: { role: 'NON_HEALTH', note: 'Account security factor.' },
  MfaLoginChallenge: { role: 'NON_HEALTH', note: 'Account security challenge.' },
  ConsentPolicy: { role: 'NON_HEALTH', note: 'Consent policy text and lifecycle.' },
  HealthConsent: { role: 'NON_HEALTH', note: 'Consent decision (append-only); not a health fact.' },
  SharePermission: { role: 'NON_HEALTH', note: 'Authorisation grant.' },
  AuditEvent: { role: 'NON_HEALTH', note: 'Audit trail (append-only).' },
  DocumentProcessingOutbox: { role: 'NON_HEALTH', note: 'Job dispatch outbox (IDs only).' },
  StaffAccount: { role: 'NON_HEALTH', note: 'Staff identity.' },
  StaffInvitation: { role: 'NON_HEALTH', note: 'Staff onboarding token.' },
  StaffSession: { role: 'NON_HEALTH', note: 'Staff session.' },
  StaffRoleAssignment: { role: 'NON_HEALTH', note: 'Staff authorisation.' },
  StaffAccessGrant: { role: 'NON_HEALTH', note: 'Break-glass grant (authorisation evidence).' },
  StaffAccessReview: { role: 'NON_HEALTH', note: 'Access review evidence.' },
};

export const HEALTH_RECORD_TABLES = Object.entries(TABLE_REGISTRY)
  .filter((entry): entry is [string, HealthRecordEntry] => entry[1].role === 'HEALTH_RECORD')
  .map(([table, entry]) => ({ table, ...entry }));

export const EDITABLE_HEALTH_RECORD_TABLES = HEALTH_RECORD_TABLES.filter(
  (entry): entry is (typeof HEALTH_RECORD_TABLES)[number] & { correction: { editable: true; routeKey: string } } =>
    entry.correction.editable,
);

/** Numeric columns of health records that are not quantities of her health, each with why (every other one must be declared above; tested). */
export const NON_QUANTITY_NUMERIC_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  MedicalCondition: { termVersion: 'version of the vocabulary' },
  MovementSession: { movements: 'a count of presses she made, not a measurement with a unit (H3)' },
  FeedingEntry: { amount: 'what she gave her baby, in the unit she chose (millilitres or fluid ounces, kept beside it and never converted); not a measurement of her health (H3)' },
  PlanItem: { position: 'the order of her own list (H3)' },
  AppointmentNote: { position: 'the order of her own notes (H4)' },
  MigraineEpisode: { listsVersion: 'version of the migraine lists' },
  SkinHairDetail: { listsVersion: 'version of the body-area list' },
  PainDetail: { listsVersion: 'version of the pain-feel list' },
  SymptomEntry: {
    termVersion: 'version of the vocabulary',
    painScore: 'her choice of a step on the 0 to 10 pain scale (wellbeing-scales.ts): a label on an ordinal scale, not an amount',
    painLocationsVersion: 'version of the vocabulary',
  },
  WellbeingCheckIn: { rating: 'her choice of a step on a 1 to 5 scale (wellbeing-scales.ts): a label on an ordinal scale, not an amount' },
  ActivityEntry: { termVersion: 'version of the vocabulary' },
  PregnancyPhoto: { fileSize: 'the size of the stored file in bytes: a property of the file, not an amount any analysis reads' },
  PregnancyDating: { ageDays: 'the age a scan or an embryo had, in days: a count of days she was given, not an amount any analysis reads' },
  LifeStageEntry: { position: 'the order in which she confirmed her stages: 1, 2, 3 ...; a sequence number, not an amount' },
  FoodEntry: { categoriesVersion: 'version of the vocabulary' },
  HydrationEntry: { termVersion: 'version of the vocabulary' },
  ReproductiveObservation: { indicatorVersion: 'version of the vocabulary' },
  Medication: { routeVersion: 'version of the vocabulary', formVersion: 'version of the vocabulary' },
  MedicationSchedule: { daysOfWeek: 'ISO weekday numbers: labels of days, not amounts' },
  MedicalDocument: { fileSize: 'size of the stored file, not a fact about her health' },
  LaboratoryResult: { testVersion: 'version of the laboratory vocabulary (M5.5)' },
};
