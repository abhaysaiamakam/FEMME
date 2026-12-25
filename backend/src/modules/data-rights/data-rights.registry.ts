/**
 * M2.7 (plan §3.1, D3; GOV-015, SEC-071): what every table holds and what export, deletion and retention do with it.
 * Conformance tests fail when a table is missing here or when a claim disagrees with the database, so that none of the
 * three can silently miss a table added later. Stage A only declares; nothing is exported or deleted by this file.
 * Retention **periods and legal bases are not set**: they come to the owner before stage E (D12).
 */
export type Sensitivity = 'HEALTH' | 'PERSONAL' | 'SECURITY' | 'OPERATIONAL' | 'STAFF' | 'REFERENCE';

export type RetentionCategory =
  | 'MEDICAL_RECORDS'
  | 'MEDICAL_DOCUMENTS'
  | 'ACCOUNT'
  | 'SECURITY_CREDENTIALS'
  | 'CONSENT_EVIDENCE'
  | 'AUDIT_LOGS'
  | 'TEMPORARY_PROCESSING'
  | 'DATA_RIGHTS_LEDGER'
  | 'STAFF_AND_GOVERNANCE'
  | 'NOTIFICATION_HISTORY'
  | 'AI_CONVERSATIONS'
  | 'ENGAGEMENT_COUNTS'
  | 'ADAPTATION_OUTCOMES'
  | 'PROACTIVE_ITEMS'
  | 'REPORTS';

/** DAT-031 categories for which FEMME collects nothing yet; each needs a policy when its feature ships. */
export const NOT_COLLECTED_YET = ['VOICE_RECORDINGS', 'TRANSCRIPTS', 'AI_CONVERSATIONS', 'BEHAVIOURAL_TELEMETRY'] as const;

/**
 * CASCADE: her rows go when her account row goes. ANONYMISE: the rows stay and her identifier is cleared. EXPLICIT: the
 * database does not reach them; the deletion workflow must. RETAIN: kept on purpose, without identifying her directly.
 * NOT_HERS: holds nothing about a patient.
 */
export type Erasure = 'CASCADE' | 'ANONYMISE' | 'EXPLICIT' | 'RETAIN' | 'NOT_HERS';

/** What a column that names a person means. */
export type PersonColumn = 'HER' | 'ACTOR' | 'OTHER_PATIENT' | 'STAFF' | 'HASH' | 'NOT_A_PERSON';

export interface DataRightsEntry {
  /** What it holds, in plain words (the inventory shows this). */
  holds: string;
  sensitivity: Sensitivity;
  /** In her export, or the reason it is not. */
  export: 'INCLUDED' | { excluded: string };
  erasure: Erasure;
  retention: RetentionCategory;
  people?: Record<string, PersonColumn>;
}

const record = (holds: string, people: Record<string, PersonColumn> = { userId: 'HER' }): DataRightsEntry =>
  ({ holds, sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'MEDICAL_RECORDS', people });
const document = (holds: string, people?: Record<string, PersonColumn>): DataRightsEntry =>
  ({ holds, sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'MEDICAL_DOCUMENTS', ...(people ? { people } : {}) });
const setting = (holds: string): DataRightsEntry =>
  ({ holds, sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } });
const secret = (holds: string): DataRightsEntry =>
  ({ holds, sensitivity: 'SECURITY', export: { excluded: 'credentials, tokens and sessions are never exported (D5)' }, erasure: 'CASCADE', retention: 'SECURITY_CREDENTIALS', people: { userId: 'HER' } });
const staff = (holds: string, people?: Record<string, PersonColumn>): DataRightsEntry =>
  ({ holds, sensitivity: 'STAFF', export: { excluded: 'staff data, not hers' }, erasure: 'NOT_HERS', retention: 'STAFF_AND_GOVERNANCE', ...(people ? { people } : {}) });
const reference = (holds: string, people?: Record<string, PersonColumn>): DataRightsEntry =>
  ({ holds, sensitivity: 'REFERENCE', export: { excluded: 'platform reference content, not hers' }, erasure: 'NOT_HERS', retention: 'STAFF_AND_GOVERNANCE', ...(people ? { people } : {}) });

export const DATA_RIGHTS_REGISTRY: Record<string, DataRightsEntry> = {
  // --- account and settings
  User: { holds: 'her account: email, password hash, status and security timestamps (the export leaves out the hash)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT' },
  HealthProfile: record('identity details of her health profile, including frozen legacy columns'),
  ProfileLegacyData: record('legacy profile values kept unreviewed'),
  UserPreferences: setting('time zone, language, units and interaction settings'),
  NotificationPreference: setting('notification settings'),
  KnownDevice: secret('hashes of sign-in signatures seen lately, to report a new device'),
  NotificationSettings: setting('quiet hours and daily limit for notifications'),
  NotificationCategoryControl: setting('paused and snoozed notification categories'),
  Notification: { holds: 'notifications to her: a type code, ids and times; no text and no health content', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'NOTIFICATION_HISTORY', people: { userId: 'HER' } },
  NotificationDelivery: { holds: 'where each channel of a notification stands', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'NOTIFICATION_HISTORY', people: { userId: 'HER' } },
  OnboardingState: setting('onboarding progress'),
  JourneySelection: setting('journeys she chose'),
  PreferenceEntry: setting('her experience preferences: the ones she set and the suggestions she was shown'),
  PreferenceChange: setting('the last changes to each of her experience preferences, so she can undo one'),
  EngagementDay: { holds: 'daily counts of which features and input methods she used (counts only; no content and no health value)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ENGAGEMENT_COUNTS', people: { userId: 'HER' } },
  ReportDraft: { holds: 'a doctor-ready report she is preparing: her choices, her own words for the reason and questions, and a snapshot of what the report will say until it is rendered or expires', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'REPORTS', people: { userId: 'HER' } },
  ReportArtefact: { holds: 'the facts about a report she approved (when, how many pages, its checksum); the encrypted file is removed with it', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'REPORTS', people: { userId: 'HER' } },
  ProactiveObservation: { holds: 'what FEMME noticed and offered to look at with her: references to her own records, a wording key and whole numbers and dates (no health value)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'PROACTIVE_ITEMS', people: { userId: 'HER' } },
  BehaviourSetting: setting('the phone signals she switched on'),
  BehaviourDay: { holds: 'daily totals from her phone for the signals she switched on: a number a day, never an app name or content', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  ProactiveKindStat: setting('what she did with each kind of proactive item, as counts'),
  ProactiveDecision: { holds: 'why the proactive engine said or held back something for her, as reason codes', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'PROACTIVE_ITEMS', people: { userId: 'HER' } },
  ProactiveRun: { holds: 'counts of one pass of the proactive scheduler; names no woman', sensitivity: 'OPERATIONAL', export: { excluded: 'aggregate across women, not hers' }, erasure: 'NOT_HERS', retention: 'PROACTIVE_ITEMS' },
  AdaptationFeedback: setting('her answers to "was this change helpful?" about changes to her experience'),
  AdaptationOutcome: { holds: 'what became of each change to her experience: the setting, how it changed, the day and whole percentages (counts only; no value and no health data)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ADAPTATION_OUTCOMES', people: { userId: 'HER' } },
  PersonalisationMetricDay: { holds: 'one aggregate number per day for the evaluation of personalisation; names no woman and keeps no group under five', sensitivity: 'OPERATIONAL', export: { excluded: 'aggregate across women, not hers' }, erasure: 'NOT_HERS', retention: 'ADAPTATION_OUTCOMES' },
  PersonalisationControl: setting('whether she paused the counting of how she uses the app'),
  OnboardingStepControl: setting('onboarding steps she postponed or dismissed'),
  ModuleSelection: setting('modules she switched on or off'),
  // --- health records
  MedicalCondition: record('conditions'),
  HealthEvent: record('health events and healthcare interactions'),
  SymptomEntry: record('symptoms, including those set aside as duplicates'),
  CycleRecord: record('periods, including those set aside as duplicates'),
  TryingPeriod: record('when she was trying to conceive'),
  LifeStageEntry: record('the life stages she confirmed'),
  PregnancyDating: record('the bases she gave for dating her pregnancies'),
  PregnancyMilestone: record('the milestones she noted in her pregnancies'),
  Appointment: record('her appointments'),
  MovementSession: record('the sessions in which she counted her baby\'s movements'),
  Contraction: record('the contractions she timed'),
  FeedingEntry: record('her feeding log'),
  PlanItem: record('her hospital bag checklist and birth plan'),
  AppointmentNote: record('her notes about her appointments'),
  PregnancyBodyChange: record('how she noted her body changing in her pregnancies'),
  PregnancyPhoto: record('the photographs she kept in her pregnancies (the files are exported too)'),
  PregnancyTest: record('pregnancy tests she recorded'),
  AttemptDay: record('her optional attempts log'),
  FertilityLogSetting: setting('whether her attempts log is on'),
  AiSetting: { holds: 'how long her AI conversations are kept', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiConversation: { holds: 'her conversations with FEMME AI (title and times; the words are in the messages)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiMemoryItem: { holds: 'what she asked FEMME AI to remember (preferences and context, never health details)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiVendorRequest: { holds: 'a pointer to each request held by an AI provider that keeps data, so its deletion can be asked for (no content; empty unless such a provider is used)', sensitivity: 'SECURITY', export: { excluded: 'an internal pointer used to delete what a provider holds; it holds none of her information' }, erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiTrace: { holds: 'what FEMME AI was given for each of her questions, by reference: kinds used, record references, rule versions and timings, and how each answer was made safe: what the urgent-symptom screen found, whether a model answer was used or replaced and why and which records and reviewed content an answer cited (tokens and keys; codes and counts only; never the question, the answer or any text)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiMessageFeedback: { holds: 'what she said about one of FEMME AI\'s answers: one code (helpful, not helpful, unsafe, wrong record, other) and when; never free text', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiActionToken: { holds: "a short-lived, single-use confirmation for one action FEMME AI prepared (M13.6): only a hash of the token, which draft and revision and content it was for, and whether it was used; never the token", sensitivity: 'SECURITY', export: { excluded: 'a confirmation token is a credential: only its hash is stored, and credentials are never exported (D5)' }, erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiRecordDraft: { holds: 'entries FEMME AI prepared from her own words for her to confirm, and has not saved: the kind, the values she said, the words they came from and whether she confirmed, discarded or let it expire (24 hours); not a health record until she confirms it', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  AiMessage: { holds: 'the words of her conversations with FEMME AI', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'AI_CONVERSATIONS', people: { userId: 'HER' } },
  FertilityDocument: document('documents she linked to the fertility journey', { userId: 'HER' }),
  PmddDay: record('her private daily PMDD entries'),
  BleedingDay: record('bleeding days'),
  ReproductiveObservation: record('cycle and fertility observations'),
  ReproductiveHistory: record('reproductive history'),
  Pregnancy: record('pregnancies'),
  ContraceptionPeriod: record('contraception periods'),
  Allergy: record('allergies'),
  FamilyHistoryEntry: record('family history'),
  LifestyleProfile: record('lifestyle profile'),
  HealthGoal: record('goals'),
  ProfileSectionAssertion: record('statements such as "none known" for a profile section'),
  Medication: record('medications'),
  MedicationSchedule: record('medication schedules'),
  LoggingReminder: { holds: 'reminders she turned on to log what a finding still needs (which finding, what time)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  PeriodsStoppedStatement: { holds: 'her statement that her periods have stopped, and the date of the last one', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  NoHormonalMedicinesStatement: { holds: 'her statement that she does not use hormonal medicines', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  PatternSearchSetting: { holds: 'that she turned on the search of her own records for patterns', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  CheckInSchedule: { holds: 'check-ins and tracking reminders she chose (kind, days, time)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { userId: 'HER' } },
  CheckInPreference: setting('her choices for check-in follow-ups'),
  CheckInOccurrence: { holds: 'check-in times planned from her schedules (times only)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'NOTIFICATION_HISTORY', people: { userId: 'HER' } },
  LabFollowUpReminder: { holds: 'reminders she asked for after reviewing a document (ids and times only)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'NOTIFICATION_HISTORY', people: { userId: 'HER' } },
  MedicationReminderSetting: setting('which medications she wants reminding about'),
  MedicationReminderPreference: setting('her choices for all medication reminders'),
  MedicationReminder: { holds: 'reminders planned from her schedules (times only)', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'NOTIFICATION_HISTORY', people: { userId: 'HER' } },
  MigraineEpisode: record('what came with headaches she marked as migraine episodes'),
  MigraineEpisodeMedicine: record('doses she linked to a migraine episode and what she said about them'),
  PainDetail: record('what her pelvic pain or cramps were like, including answers only she can read'),
  PainDetailMedicine: record('doses she linked to a pain record and what she said about them'),
  SkinHairDetail: record('where on her body she recorded acne, hair growth or hair loss'),
  MedicationDoseLog: record('doses taken, skipped or missed'),
  MedicationReaction: record('medication reactions'),
  Measurement: record('measurements, including those set aside as duplicates'),
  LaboratoryResult: record('laboratory results, including those set aside as duplicates'),
  SleepEntry: record('sleep'),
  ActivityEntry: record('activity'),
  FoodEntry: record('food'),
  HydrationEntry: record('drinks'),
  WellbeingCheckIn: record('mood and stress check-ins'),
  JournalEntry: record('journal text'),
  RecordRevision: record('earlier versions of her records', { userId: 'HER', actorId: 'ACTOR' }),
  DuplicateDecision: record('her decisions about possible duplicates', { userId: 'HER', actorId: 'ACTOR', undoneById: 'ACTOR' }),
  // --- documents
  MedicalDocument: document('documents she uploaded (the files are in private storage)', { userId: 'HER' }),
  DocumentTag: document('her filing labels for documents', { userId: 'HER' }),
  DocumentConditionMention: document('conditions named in her documents, with the sentence and her answer', { userId: 'HER' }),
  ConditionPromptRefusal: setting('conditions she asked not to be asked about'),
  DocumentTagLink: document('which documents carry which labels', { userId: 'HER' }),
  DocumentEvent: document('the history of each of her documents (event names, times and ids only)', { userId: 'HER' }),
  DocumentExtraction: document('text extraction runs of a document'),
  DocumentObservation: document('values read from a document', { reviewedById: 'ACTOR' }),
  DocumentObservationReview: document('her reviews of those values', { actorId: 'ACTOR' }),
  DocumentProcessingOutbox: { holds: 'pending processing messages (ids only)', sensitivity: 'OPERATIONAL', export: { excluded: 'internal queueing, no content of hers' }, erasure: 'CASCADE', retention: 'TEMPORARY_PROCESSING' },
  // --- derived
  CyclePrediction: record('cycle estimates'),
  Finding: record('calculated findings about her records', { userId: 'HER', supersededById: 'NOT_A_PERSON' }),
  FindingDeletionGeneration: record('which kinds of calculated summary you have deleted, and how often'),
  FindingEvidenceSet: record('that the records behind a finding were recorded'),
  FindingEvidence: record('which records each finding counted or left out'),
  FindingInput: record('which records each finding used'),
  SafetyNotice: { holds: 'which safety rule matched which of her records', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'MEDICAL_RECORDS', people: { userId: 'HER' } },
  FindingRulePin: { holds: 'which rule versions each finding used', sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'MEDICAL_RECORDS' },
  OutboxEvent: { holds: 'queued recalculation messages; some name her account id', sensitivity: 'OPERATIONAL', export: { excluded: 'internal queueing, no content of hers' }, erasure: 'EXPLICIT', retention: 'TEMPORARY_PROCESSING' },
  // --- consent, sharing, access
  HealthConsent: { holds: 'her consent decisions', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'CONSENT_EVIDENCE', people: { userId: 'HER', decidedById: 'ACTOR' } },
  ConsentEvidence: { holds: 'consent decisions of erased accounts: purpose, policy version and hash, decision, times, a hash of the id', sensitivity: 'PERSONAL', export: { excluded: 'exists only after the account is erased' }, erasure: 'RETAIN', retention: 'CONSENT_EVIDENCE', people: { subjectHash: 'HASH' } },
  SharePermission: { holds: 'access she granted or received (her export omits who the other person is, D5)', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'CASCADE', retention: 'ACCOUNT', people: { ownerId: 'HER', recipientId: 'OTHER_PATIENT' } },
  AuditEvent: { holds: 'who did what and when, ids only; may hold IP address, user agent and ids in resourceId', sensitivity: 'PERSONAL', export: 'INCLUDED', erasure: 'ANONYMISE', retention: 'AUDIT_LOGS', people: { actorId: 'ACTOR', subjectId: 'HER' } },
  // --- security
  AuthSession: secret('sign-in sessions with IP address and user agent'),
  EmailVerificationToken: secret('email verification tokens'),
  PasswordResetToken: secret('password reset tokens'),
  AccountReactivationToken: secret('links that reactivate a deactivated account'),
  MfaTotpFactor: secret('second-factor secret'),
  MfaRecoveryCode: secret('recovery code hashes'),
  MfaLoginChallenge: secret('second-factor sign-in challenges'),
  IdempotencyRecord: { holds: 'hashes that stop a repeated request creating twice', sensitivity: 'OPERATIONAL', export: { excluded: 'hashes only' }, erasure: 'CASCADE', retention: 'TEMPORARY_PROCESSING', people: { userId: 'HER' } },
  // --- data rights
  ExportRequest: { holds: 'exports she asked for', sensitivity: 'OPERATIONAL', export: { excluded: 'the exports themselves' }, erasure: 'CASCADE', retention: 'DATA_RIGHTS_LEDGER', people: { userId: 'HER', requestedById: 'ACTOR' } },
  DeletionRequest: { holds: 'erasure ledger; her id and notice address only until it completes, then a hash of the id', sensitivity: 'PERSONAL', export: { excluded: 'operational ledger' }, erasure: 'ANONYMISE', retention: 'DATA_RIGHTS_LEDGER', people: { userId: 'HER', requestedById: 'ACTOR', subjectHash: 'HASH', erasedSubjectId: 'HER' } },
  LegalHold: { holds: 'holds placed on an account, with a reason', sensitivity: 'PERSONAL', export: { excluded: 'may be legally restricted; for legal review (M6.4)' }, erasure: 'ANONYMISE', retention: 'DATA_RIGHTS_LEDGER', people: { userId: 'HER', subjectHash: 'HASH', placedById: 'STAFF', releasedById: 'STAFF' } },
  ExtractionCorrectionCount: { holds: 'daily counts of reviewed values per pipeline version, with no person, document or value', sensitivity: 'OPERATIONAL', export: { excluded: 'counts only, not hers' }, erasure: 'NOT_HERS', retention: 'STAFF_AND_GOVERNANCE' },
  RetentionRun: { holds: 'how many rows each purge removed', sensitivity: 'OPERATIONAL', export: { excluded: 'counts only, not hers' }, erasure: 'NOT_HERS', retention: 'DATA_RIGHTS_LEDGER' },
  // --- staff
  StaffAccessGrant: { holds: 'break-glass requests: which account, why, what was accessed', sensitivity: 'STAFF', export: { excluded: 'staff data (D5); her access history comes from audit events' }, erasure: 'ANONYMISE', retention: 'AUDIT_LOGS', people: { subjectUserId: 'HER', requestedById: 'STAFF', approvedById: 'STAFF', revokedById: 'STAFF', reviewedById: 'STAFF' } },
  StaffAccessReview: staff('periodic reviews of staff access'),
  StaffAccount: staff('staff accounts', { invitedById: 'STAFF', disabledById: 'STAFF' }),
  StaffInvitation: staff('staff invitations'),
  StaffRoleAssignment: staff('staff roles', { grantedById: 'STAFF', revokedById: 'STAFF' }),
  StaffSession: staff('staff sessions'),
  // --- reference and governance
  ConsentPolicy: reference('consent policy texts and versions'),
  ContentItem: reference('governed content items', { createdById: 'STAFF' }),
  ContentVersion: reference('governed content versions', { publishedById: 'STAFF', retiredById: 'STAFF' }),
  ContentVersionEvidence: reference('evidence behind content'),
  ContentVersionRule: reference('rules content relies on'),
  GovernanceReview: staff('periodic reviews of clinical knowledge', { recordedById: 'STAFF' }),
  GovernanceDigest: reference('that a weekly review reminder was sent, counts only'),
  ContentReview: staff('review decisions and comments on content, with the sources as reviewed'),
  EvidenceSourceRevision: reference('earlier states of evidence sources'),
  EvidenceSource: reference('evidence sources', { createdById: 'STAFF', assessedById: 'STAFF', retiredById: 'STAFF' }),
  RuleDefinition: reference('rules', { createdById: 'STAFF' }),
  RuleVersion: reference('rule versions'),
  RuleVersionEvidence: reference('evidence behind rules'),
  RuleUsage: reference('where rule versions are used'),
};
