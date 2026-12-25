import { DATA_RIGHTS_REGISTRY, type RetentionCategory } from '../data-rights.registry.js';

/**
 * Retention periods (M2.7 stage E; D12, DAT-030, DAT-031). Owner-approved **placeholders**, 2026-12-08: **not legally
 * reviewed** (R-27, M6.4). Each period is one number that can change. A legal hold always wins.
 */
export const LEGAL_BASIS = 'PLACEHOLDER_NOT_LEGALLY_REVIEWED';
export const RETENTION_POLICY_VERSION = 1;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Calendar months are counted as 30 days: a placeholder needs no finer rule. */
const MONTH = 30 * DAY;

export interface RetentionPolicy {
  /** The number in the approved proposal. */
  id: string;
  what: string;
  category: RetentionCategory;
  tables: readonly string[];
  /** Null: kept until she or the platform removes it; no purge. */
  keepFor: number | null;
  /** What the period is counted from, in words. */
  from: string;
}

const kept = (id: string, what: string, category: RetentionCategory, tables: readonly string[], from: string): RetentionPolicy => ({ id, what, category, tables, keepFor: null, from });
const purged = (id: string, what: string, category: RetentionCategory, tables: readonly string[], keepFor: number, from: string): RetentionPolicy => ({ id, what, category, tables, keepFor, from });

/** From the data-rights registry, so that a new health table is covered without being listed twice. */
const tablesOf = (category: RetentionCategory): string[] => Object.entries(DATA_RIGHTS_REGISTRY).filter(([, entry]) => entry.retention === category).map(([table]) => table);

export const RETENTION_POLICIES: readonly RetentionPolicy[] = [
  kept('R1', 'health records, their history and findings', 'MEDICAL_RECORDS', tablesOf('MEDICAL_RECORDS'), 'until she deletes them or her account'),
  kept('R2', 'uploaded medical documents', 'MEDICAL_DOCUMENTS', tablesOf('MEDICAL_DOCUMENTS'), 'until she deletes them or her account'),
  kept('R3', 'her account, settings, consent and shares (deactivated accounts included)', 'ACCOUNT', ['User', 'UserPreferences', 'BehaviourSetting', 'BehaviourDay', 'NotificationPreference', 'LoggingReminder', 'PeriodsStoppedStatement', 'NoHormonalMedicinesStatement', 'PatternSearchSetting', 'NotificationSettings', 'NotificationCategoryControl', 'CheckInSchedule', 'CheckInPreference', 'MedicationReminderSetting', 'MedicationReminderPreference', 'OnboardingState', 'JourneySelection', 'OnboardingStepControl', 'ModuleSelection', 'PreferenceEntry', 'PreferenceChange', 'AdaptationFeedback', 'ProactiveKindStat', 'PersonalisationControl', 'ConditionPromptRefusal', 'FertilityLogSetting', 'HealthConsent', 'SharePermission', 'MfaTotpFactor', 'MfaRecoveryCode'], 'until her account is deleted'),
  purged('R4', 'export files', 'TEMPORARY_PROCESSING', [], 0, 'the expiry of the export'),
  purged('R5', 'records of exports', 'DATA_RIGHTS_LEDGER', ['ExportRequest'], 12 * MONTH, 'when the export was asked for'),
  purged('R6', 'sign-in sessions that ended or expired', 'SECURITY_CREDENTIALS', ['AuthSession'], 30 * DAY, 'when the session ended'),
  purged('R7', 'used or expired links and sign-in challenges', 'SECURITY_CREDENTIALS', ['EmailVerificationToken', 'PasswordResetToken', 'AccountReactivationToken', 'MfaLoginChallenge'], 7 * DAY, 'expiry'),
  purged('R8', 'repeated-request markers', 'TEMPORARY_PROCESSING', ['IdempotencyRecord'], 0, 'their expiry: 24 hours after the request, or 30 days for an offline operation (M2.9 D5)'),
  purged('R9', 'delivered internal messages', 'TEMPORARY_PROCESSING', ['OutboxEvent', 'DocumentProcessingOutbox'], 7 * DAY, 'delivery'),
  purged('R10', 'failed internal messages (a failed file removal is kept: it is the only pointer to the file)', 'TEMPORARY_PROCESSING', ['OutboxEvent', 'DocumentProcessingOutbox'], 30 * DAY, 'the last attempt'),
  purged('R11', 'half-finished upload and export files', 'TEMPORARY_PROCESSING', [], 24 * HOUR, 'last change'),
  purged('R12', 'audit events', 'AUDIT_LOGS', ['AuditEvent'], 24 * MONTH, 'the event'),
  purged('R13', 'finished or cancelled deletion requests', 'DATA_RIGHTS_LEDGER', ['DeletionRequest'], 12 * MONTH, 'completion or cancellation'),
  purged('R14', 'consent evidence of erased accounts', 'CONSENT_EVIDENCE', ['ConsentEvidence'], 36 * MONTH, 'the erasure'),
  purged('R15', 'break-glass records about erased accounts', 'AUDIT_LOGS', ['StaffAccessGrant'], 24 * MONTH, 'the end of the grant'),
  purged('R16', 'log of purge runs', 'DATA_RIGHTS_LEDGER', ['RetentionRun'], 12 * MONTH, 'the run'),
  // numbered after the proposal's R19 (not collected) and R20 (backups); approved with the M8.1 plan, D7
  purged('R21', 'notification and reminder history', 'NOTIFICATION_HISTORY', ['Notification', 'NotificationDelivery', 'MedicationReminder', 'CheckInOccurrence', 'LabFollowUpReminder'], 12 * MONTH, 'when the notification was created, or the time the reminder or check-in was for'),
  purged('R22', 'sign-in signatures not seen lately', 'SECURITY_CREDENTIALS', ['KnownDevice'], 90 * DAY, 'the last sign-in with it'),
  // M13.1: the platform removes nothing by a fixed period; the AI purge job removes what her own retention choice no longer keeps
  purged('R24', 'daily counts of how she uses the app (M14.1; counts only, no content)', 'ENGAGEMENT_COUNTS', ['EngagementDay'], 90 * DAY, 'the day counted'),
  purged('R25', 'what became of each change to her experience (M14.3; counts only)', 'ADAPTATION_OUTCOMES', ['AdaptationOutcome'], 180 * DAY, 'the day of the change'),
  purged('R26', 'the daily evaluation numbers of personalisation (M14.3; aggregates, no woman named)', 'ADAPTATION_OUTCOMES', ['PersonalisationMetricDay'], 400 * DAY, 'the day of the number'),
  purged('R27', 'items FEMME raised on its own, after they ended (M14.4; references and wording keys, no health value)', 'PROACTIVE_ITEMS', ['ProactiveObservation'], 180 * DAY, 'the end of the item'),
  purged('R28', 'the reasons the proactive engine said or held back something (M14.4; codes only)', 'PROACTIVE_ITEMS', ['ProactiveDecision'], 90 * DAY, 'the day of the decision'),
  purged('R29', 'counts of passes of the proactive scheduler (M14.4; names no woman)', 'PROACTIVE_ITEMS', ['ProactiveRun'], 400 * DAY, 'the pass'),
  purged('R30', 'doctor-ready report drafts that were never approved (M9.3; the content is removed after 7 days, the row after this)', 'REPORTS', ['ReportDraft'], 30 * DAY, 'the last change'),
  kept('R31', 'reports she approved (M9.3): kept until she deletes them or her account', 'REPORTS', ['ReportArtefact'], 'until she deletes them or her account'),
  kept('R23', 'AI conversations and AI settings: kept for the period she chooses (this milestone: this conversation only, 30 days, 90 days or until she deletes), removed by the AI purge job', 'AI_CONVERSATIONS', tablesOf('AI_CONVERSATIONS'), 'the last message, by her choice'),
  kept('R17', 'staff accounts and access reviews, and legal holds', 'STAFF_AND_GOVERNANCE', ['StaffAccount', 'StaffInvitation', 'StaffRoleAssignment', 'StaffSession', 'StaffAccessReview', 'LegalHold'], 'evidence of how access was controlled'),
  kept('R18', 'consent policies, rules, content and evidence', 'STAFF_AND_GOVERNANCE', ['ConsentPolicy', 'ContentItem', 'ContentVersion', 'ContentVersionEvidence', 'ContentVersionRule', 'ContentReview', 'GovernanceReview', 'GovernanceDigest', 'EvidenceSource', 'EvidenceSourceRevision', 'RuleDefinition', 'RuleVersion', 'RuleVersionEvidence', 'RuleUsage', 'ExtractionCorrectionCount'], 'past results must stay explainable'),
];

export const policy = (id: string): RetentionPolicy => RETENTION_POLICIES.find((value) => value.id === id)!;
