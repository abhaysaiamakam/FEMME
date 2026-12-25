import type { AiCategory } from '../../generated/prisma/client.js';

/**
 * The capability matrix (M14.5 D16): for every table of health records, how FEMME AI reads it, how she records it by conversation, and
 * where her personalisation reaches it. Nothing is silent: a gap is a stated reason, and the conformance tests fail when a table is
 * added to the registry without a row here, when a row names a reader or a draft kind that does not exist, or when a row's evidence
 * file does not mention the table. The rows are the decisions; the code they describe is checked against them.
 */
export interface TableCapability {
  /** The AI category her consent is given for, or null when the record is withheld from FEMME AI on purpose (the reason is in `read`). */
  readonly category: AiCategory | null;
  /** `domain:<key>` (the shared retrieval), a contributor class, `FINDINGS: <how>` (read only as stored findings), or `WITHHELD: <reason>`. */
  readonly read: string;
  /** The conversational draft kinds that record it; empty only with `noLogReason`. */
  readonly logKinds: readonly string[];
  readonly noLogReason?: string;
  /** The part of her experience her preferences arrange for it: a home section (today, cycle, conditions, pregnancy, labs, documents, timeline, insights, ai, wellness). */
  readonly section: string;
  /** A test file that exercises the row and names the table. */
  readonly evidence: string;
}

export const TABLE_CAPABILITIES: Readonly<Record<string, TableCapability>> = {
  MedicalCondition: { category: 'CONDITIONS', read: 'domain:conditions', logKinds: ['CONDITION'], section: 'conditions', evidence: 'test/ai-actions.e2e-spec.ts' },
  HealthEvent: { category: 'CONDITIONS', read: 'domain:health-events', logKinds: ['HEALTH_EVENT'], section: 'timeline', evidence: 'test/ai-orchestrator.e2e-spec.ts' },
  SymptomEntry: { category: 'CONDITIONS', read: 'domain:symptoms', logKinds: ['SYMPTOM', 'SYMPTOM_UPDATE'], section: 'conditions', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  SleepEntry: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['SLEEP'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  ActivityEntry: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['ACTIVITY'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  FoodEntry: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['FOOD'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  HydrationEntry: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['DRINK'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  WellbeingCheckIn: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['CHECK_IN'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  JournalEntry: { category: null, read: 'WITHHELD: her private journal text is never read by FEMME AI (ADR-050, M10.1 D5)', logKinds: ['JOURNAL'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  TryingPeriod: { category: 'REPRODUCTIVE', read: 'FertilityJourneyContributor', logKinds: ['TRYING_START', 'TRYING_END'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  PregnancyDating: { category: 'PREGNANCY', read: 'domain:pregnancy', logKinds: ['PREGNANCY_DATING'], section: 'pregnancy', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  PregnancyPhoto: { category: null, read: 'WITHHELD: an image is never sent to a model (ADR-050)', logKinds: [], noLogReason: 'a photo is an uploaded file; FEMME AI never records or reads one', section: 'pregnancy', evidence: 'test/ai-retrieval.e2e-spec.ts' },
  PregnancyBodyChange: { category: 'PREGNANCY', read: 'PregnancyToolsContributor', logKinds: ['PREGNANCY_BODY_CHANGE'], section: 'pregnancy', evidence: 'test/ai-logging.e2e-spec.ts' },
  Appointment: { category: null, read: 'WITHHELD: H3 stage A; FEMME AI reads appointments from H5', logKinds: [], noLogReason: 'H5 adds logging by chat', section: 'pregnancy', evidence: 'test/pregnancy-tools.e2e-spec.ts' },
  MovementSession: { category: null, read: 'WITHHELD: H3 stage A; counts are never summarised by FEMME AI', logKinds: [], noLogReason: 'a count is pressed live, not told', section: 'pregnancy', evidence: 'test/pregnancy-tools.e2e-spec.ts' },
  Contraction: { category: null, read: 'WITHHELD: H3 stage A; timing is shown by the tool, not summarised by FEMME AI', logKinds: [], noLogReason: 'timed live', section: 'pregnancy', evidence: 'test/pregnancy-tools.e2e-spec.ts' },
  FeedingEntry: { category: null, read: 'WITHHELD: H3 stage C; her feeding log is shown by the app, not summarised by FEMME AI', logKinds: [], noLogReason: 'H5 may add logging by chat', section: 'pregnancy', evidence: 'test/postpartum.e2e-spec.ts' },
  AppointmentNote: { category: null, read: 'WITHHELD: H4 stage A; her own notes about her visits, read by FEMME AI from H5 only with her consent', logKinds: [], noLogReason: 'H5 may add logging by chat', section: 'pregnancy', evidence: 'test/appointments.e2e-spec.ts' },
  PlanItem: { category: null, read: 'WITHHELD: H3 stage A; her own plan', logKinds: [], noLogReason: 'her own list, edited by her', section: 'pregnancy', evidence: 'test/pregnancy-tools.e2e-spec.ts' },
  PregnancyMilestone: { category: 'PREGNANCY', read: 'PregnancyToolsContributor', logKinds: ['PREGNANCY_MILESTONE'], section: 'pregnancy', evidence: 'test/ai-logging.e2e-spec.ts' },
  LifeStageEntry: { category: 'REPRODUCTIVE', read: 'LifeStageJourneyContributor', logKinds: ['LIFE_STAGE'], section: 'today', evidence: 'test/ai-journey.e2e-spec.ts' },
  PregnancyTest: { category: 'REPRODUCTIVE', read: 'FertilityJourneyContributor', logKinds: ['PREGNANCY_TEST'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  AttemptDay: { category: 'REPRODUCTIVE', read: 'AttemptsJourneyContributor', logKinds: ['ATTEMPT_DAY'], section: 'cycle', evidence: 'test/ai-journey.e2e-spec.ts' },
  PmddDay: { category: 'CONDITIONS', read: 'PmddJourneyContributor', logKinds: ['PMDD_DAY'], section: 'conditions', evidence: 'test/ai-journey.e2e-spec.ts' },
  BleedingDay: { category: 'REPRODUCTIVE', read: 'domain:cycles', logKinds: ['BLEEDING_DAY'], section: 'cycle', evidence: 'test/ai-journey.e2e-spec.ts' },
  CycleRecord: { category: 'REPRODUCTIVE', read: 'domain:cycles', logKinds: ['PERIOD', 'PERIOD_END'], section: 'cycle', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  ReproductiveObservation: { category: 'REPRODUCTIVE', read: 'domain:reproductive-observations', logKinds: ['FERTILITY_OBSERVATION'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  CyclePrediction: { category: 'REPRODUCTIVE', read: 'FINDINGS: read through the stored cycle findings and the cycle-position statement, never the table itself', logKinds: [], noLogReason: 'a prediction is computed by FEMME from her records and is never typed or confirmed by chat', section: 'cycle', evidence: 'test/ai-platform-journey.e2e-spec.ts' },
  Medication: { category: 'MEDICATIONS', read: 'domain:medications', logKinds: ['MEDICINE'], section: 'conditions', evidence: 'test/ai-actions.e2e-spec.ts' },
  MedicationSchedule: { category: 'MEDICATIONS', read: 'domain:medication-schedules', logKinds: ['MEDICATION_SCHEDULE'], section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
  MigraineEpisode: { category: 'CONDITIONS', read: 'domain:migraine-episodes', logKinds: ['EPISODE_MARK'], section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
  MigraineEpisodeMedicine: { category: 'MEDICATIONS', read: 'domain:medications', logKinds: ['MIGRAINE_MEDICINE'], section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
  SkinHairDetail: { category: 'CONDITIONS', read: 'ConditionDetailsContributor', logKinds: [], noLogReason: 'skin and hair details are recorded as parts of a symptom entry (SYMPTOM draft), never on their own', section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
  PainDetail: { category: 'CONDITIONS', read: 'domain:pain-details', logKinds: [], noLogReason: 'pain details are recorded as parts of a symptom entry (SYMPTOM draft), never on their own', section: 'conditions', evidence: 'test/ai-orchestrator.e2e-spec.ts' },
  PainDetailMedicine: { category: 'MEDICATIONS', read: 'domain:medications', logKinds: ['PAIN_MEDICINE'], section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
  MedicationDoseLog: { category: 'MEDICATIONS', read: 'domain:medication-doses', logKinds: ['MEDICINE_DOSE'], section: 'conditions', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  MedicationReaction: { category: 'MEDICATIONS', read: 'domain:medication-reactions', logKinds: ['MEDICATION_REACTION'], section: 'conditions', evidence: 'test/ai-orchestrator.e2e-spec.ts' },
  Measurement: { category: 'MEASUREMENTS', read: 'domain:measurements', logKinds: ['WEIGHT', 'BODY_MEASUREMENT', 'BLOOD_PRESSURE'], section: 'today', evidence: 'test/ai-longitudinal.e2e-spec.ts' },
  LaboratoryResult: { category: 'LABS_AND_DOCUMENTS', read: 'domain:laboratory-results', logKinds: [], noLogReason: 'a laboratory value is created only by reading an uploaded document and her review of it, never from a chat sentence (M7.x)', section: 'labs', evidence: 'test/ai-longitudinal.e2e-spec.ts' },
  MedicalDocument: { category: 'DOCUMENT_EXTRACTS', read: 'DocumentObservationsContributor', logKinds: [], noLogReason: 'a document is an uploaded file with its own upload and review flow', section: 'documents', evidence: 'test/ai-assistant-documents.e2e-spec.ts' },
  HealthProfile: { category: 'PROFILE', read: 'domain:profile', logKinds: [], noLogReason: 'changed section by section through the profile forms and the statements below', section: 'today', evidence: 'test/ai-retrieval.e2e-spec.ts' },
  ReproductiveHistory: { category: 'REPRODUCTIVE', read: 'domain:reproductive-history', logKinds: ['REPRODUCTIVE_HISTORY'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  Pregnancy: { category: 'PREGNANCY', read: 'domain:pregnancy', logKinds: ['PREGNANCY_ENTRY'], section: 'pregnancy', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  ContraceptionPeriod: { category: 'REPRODUCTIVE', read: 'domain:contraception', logKinds: ['CONTRACEPTION'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  Allergy: { category: 'PROFILE', read: 'domain:allergies', logKinds: ['ALLERGY', 'ALLERGY_ASSESSMENT'], section: 'today', evidence: 'test/ai-assistant-golden.e2e-spec.ts' },
  FamilyHistoryEntry: { category: 'PROFILE', read: 'domain:family-history', logKinds: ['FAMILY_HISTORY'], section: 'today', evidence: 'test/ai-logging.e2e-spec.ts' },
  LifestyleProfile: { category: 'LIFESTYLE', read: 'WellnessJourneyContributor', logKinds: ['LIFESTYLE_PROFILE'], section: 'wellness', evidence: 'test/ai-logging.e2e-spec.ts' },
  HealthGoal: { category: 'PROFILE', read: 'domain:goals', logKinds: ['HEALTH_GOAL'], section: 'today', evidence: 'test/ai-logging.e2e-spec.ts' },
  ProfileSectionAssertion: { category: 'PROFILE', read: 'domain:profile', logKinds: ['SECTION_NONE'], section: 'today', evidence: 'test/ai-logging.e2e-spec.ts' },
  PeriodsStoppedStatement: { category: 'REPRODUCTIVE', read: 'domain:cycles', logKinds: ['PERIODS_STOPPED'], section: 'cycle', evidence: 'test/ai-logging.e2e-spec.ts' },
  NoHormonalMedicinesStatement: { category: 'MEDICATIONS', read: 'domain:medications', logKinds: ['NO_HORMONAL_MEDICINES'], section: 'conditions', evidence: 'test/ai-logging.e2e-spec.ts' },
};

/**
 * What each module of the backend does for FEMME AI and for her personalisation. `READ`: its records or results reach FEMME AI through
 * the shared retrieval; `LOG`: she can record into it by conversation (and read it); `ACT`: a controlled action changes its settings;
 * `CORE`: it is part of the AI or experience pipeline itself; `GATE`: it decides what may be read; `NA`: not applicable, with the reason.
 * `ARRANGES`: her preferences arrange how it is shown; `NA`: they do not, with the reason.
 */
export type ModuleAi = 'READ' | 'LOG' | 'ACT' | 'CORE' | 'GATE' | 'NA';
export type ModulePersonalisation = 'ARRANGES' | 'NA';
export const MODULE_CAPABILITIES: Readonly<Record<string, readonly [ModuleAi, ModulePersonalisation, string]>> = {
  'access-control': ['GATE', 'NA', 'decides every read FEMME AI makes under the AI purpose; it has no screen to arrange'],
  'ai-assistant': ['CORE', 'ARRANGES', 'the assistant itself: answer style follows her Experience Context (M14.5 D17)'],
  'ai-documents': ['READ', 'NA', 'reads document extracts only as confirmed structured values'],
  'ai-logging': ['LOG', 'NA', 'conversational logging and the controlled actions; the drafts themselves carry no arrangement'],
  'ai-orchestrator': ['CORE', 'ARRANGES', 'assembles the context and reads the Experience Context once per question'],
  'ai-platform': ['CORE', 'NA', 'provider, consent categories and the gateway: no screen to arrange'],
  'ai-safety': ['GATE', 'NA', 'safety rules are the same for everyone and are never arranged (M14.5 D19)'],
  'audit': ['NA', 'NA', 'a log of actions, never read by FEMME AI and never arranged'],
  'authentication': ['NA', 'NA', 'sign-in and sessions; no health data and no screen to arrange'],
  'bleeding-days': ['LOG', 'ARRANGES', ''],
  'check-ins': ['ACT', 'ARRANGES', 'check-in reminders are created and paused by controlled actions'],
  'condition-mentions': ['READ', 'NA', 'links mentions in her words to her conditions; read with conditions'],
  'condition-modules': ['READ', 'ARRANGES', ''],
  'consent': ['GATE', 'NA', 'her AI-category consent is the gate on every read; a preference never changes it (M14.5 D19)'],
  'cross-condition': ['READ', 'ARRANGES', 'its stored findings are readable by FEMME AI'],
  'cycle-analytics': ['READ', 'ARRANGES', ''],
  'cycle-calendar': ['READ', 'ARRANGES', ''],
  'cycle-predictions': ['READ', 'ARRANGES', ''],
  'cycle-records': ['LOG', 'ARRANGES', ''],
  'data-rights': ['NA', 'NA', 'export and deletion of her data; not an AI or arrangement surface'],
  'document-processing': ['READ', 'NA', 'reads documents server side; FEMME AI sees only confirmed structured values'],
  'duplicates': ['NA', 'NA', 'a data-quality aid with no AI reading of its own'],
  'email': ['NA', 'NA', 'delivery of mail; no health data'],
  'experience': ['CORE', 'ARRANGES', 'the one Experience Context every surface reads (M14.5 D14)'],
  'fertility': ['READ', 'ARRANGES', ''],
  'findings': ['READ', 'ARRANGES', 'stored findings are the way FEMME AI reads computed results'],
  'governance': ['NA', 'NA', 'clinical content governance; not read by FEMME AI as health data'],
  'health-analytics': ['READ', 'ARRANGES', ''],
  'health-events': ['LOG', 'ARRANGES', ''],
  'health-profile': ['LOG', 'ARRANGES', ''],
  'health-records': ['GATE', 'NA', 'the registry of every record table; the conformance tests start here'],
  'health-timeline': ['READ', 'ARRANGES', 'FEMME AI reads counts and the newest record per group (M14.5 D11)'],
  'idempotency': ['NA', 'NA', 'technical safeguard against double writes'],
  'identity': ['NA', 'NA', 'accounts and identity; never given to FEMME AI'],
  'laboratory-results': ['READ', 'ARRANGES', 'readable by FEMME AI; created only from reviewed documents (never by chat)'],
  'life-stage': ['LOG', 'ARRANGES', ''],
  'logging-reminders': ['ACT', 'ARRANGES', ''],
  'measurements': ['LOG', 'ARRANGES', ''],
  'medical-conditions': ['LOG', 'ARRANGES', ''],
  'medical-documents': ['READ', 'ARRANGES', 'documents have their own upload and review flow'],
  'medication-reminders': ['ACT', 'ARRANGES', 'reminder settings are changed by a controlled action'],
  'medications': ['LOG', 'ARRANGES', ''],
  'menopause': ['READ', 'ARRANGES', ''],
  'migraine': ['LOG', 'ARRANGES', ''],
  'notifications': ['ACT', 'ARRANGES', 'quiet hours by a controlled action'],
  'onboarding': ['READ', 'ARRANGES', 'her enabled modules and journeys are read by FEMME AI as one statement'],
  'outbox': ['NA', 'NA', 'background delivery; no health data readable by AI'],
  'pain': ['LOG', 'ARRANGES', ''],
  'pattern-discovery': ['READ', 'ARRANGES', ''],
  'pcos': ['LOG', 'ARRANGES', ''],
  'reports': ['NA', 'ARRANGES', 'a report is made, reviewed and approved by her on screen; FEMME AI preparing a draft by chat (M9.3 R12) is not built yet'],
  'lifestyle-summary': ['NA', 'ARRANGES', 'H4 stage C: FEMME AI neither reads nor logs the activity, observation or goal summaries yet (H5); the home section arranges them'],
  'appointments': ['NA', 'ARRANGES', 'H4 stage A: FEMME AI neither reads nor logs notes about visits yet (H5 adds appointment preparation by chat); the home section arranges them'],
  'behaviour': ['NA', 'ARRANGES', 'M17.1: phone signals; FEMME AI reads changes from her usual only when she allows that kind, and logs nothing; the home section arranges them'],
  'today': ['NA', 'ARRANGES', 'the Today view assembles what other modules hold; it reads nothing of its own'],
  'insight-links': ['NA', 'NA', 'her own request to calculate links across her records; the findings themselves reach FEMME AI and the home section through the findings module'],
  'wrap': ['NA', 'ARRANGES', 'her year, counted from what other modules hold, when she asks; nothing of its own'],
  'demo': ['NA', 'NA', 'says whether this is a demonstration (H0); holds nothing about anyone, so FEMME AI and personalisation have nothing to read or arrange'],
  'proactive': ['READ', 'ARRANGES', 'items she was shown reach FEMME AI as plain statements only when she asks about them; her switches, digest and discreet mode are set by screen or by chat (M14.4 D33, D34)'],
  'personalisation': ['ACT', 'ARRANGES', 'her preferences; the four arrangement preferences can be set by chat (M14.5 D15)'],
  'platform-coverage': ['GATE', 'NA', 'this matrix and its conformance tests'],
  'platform-health': ['NA', 'NA', 'operational health checks'],
  'pmdd': ['LOG', 'ARRANGES', ''],
  'pregnancy-dating': ['LOG', 'ARRANGES', ''],
  postpartum: ['NA', 'ARRANGES', 'H3 stage C: FEMME AI neither reads nor logs the feeding log or the recovery overview yet; the home section arranges them'],
  'pregnancy-tools': ['NA', 'ARRANGES', 'H3 stage A: FEMME AI neither reads nor logs these tools yet (H5 adds appointments and plan lines); the home section arranges them'],
  'private-storage': ['NA', 'NA', 'encrypted file storage; files never go to a model'],
  'reproductive-analysis': ['READ', 'ARRANGES', ''],
  'reproductive-observations': ['LOG', 'ARRANGES', ''],
  'safety': ['GATE', 'NA', 'urgent-care guidance for records; never arranged'],
  'staff': ['NA', 'NA', 'staff tools; not a woman\'s surface and never given to FEMME AI'],
  'symptom-entries': ['LOG', 'ARRANGES', ''],
  'thyroid': ['READ', 'ARRANGES', ''],
  'units': ['ACT', 'ARRANGES', 'weight unit by a controlled action'],
  'vocabularies': ['NA', 'NA', 'reference vocabularies; no personal data'],
  'voice': ['CORE', 'ARRANGES', 'spoken answers use the same pipeline and the same style (M14.5 D17)'],
  'wellbeing': ['LOG', 'ARRANGES', 'journal text stays withheld from FEMME AI'],
};
