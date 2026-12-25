/** M7.1 constants (plan §3.4). Queue payloads carry identifiers only (ADR-023). */
export const ANALYSIS_RECALCULATION_QUEUE = 'femme-analysis-recalculation';
export const ANALYSIS_RECALCULATION_JOB = 'recalculate-finding';
/** A first computation for an owner who has no current finding of an analysis yet (M7.2, plan D11). */
export const ANALYSIS_REQUEST_JOB = 'compute-requested';
export const ANALYSIS_REQUESTED_EVENT = 'analysis.requested';

/** Outbox event written by the database when a finding becomes stale (migration 20261206140000). */
export const FINDING_STALE_EVENT = 'finding.stale';

/** The one analysis whose rule depends on the slot: an approved relationship, named by the subject (M11.4, stage C). */
export const RELATIONSHIP_ANALYSIS_KEY = 'cross-condition-relationship';

/** The search of her own records over an approved list of pairs (M11.6); shown only while she has it turned on. */
export const DISCOVERY_ANALYSIS_KEY = 'pattern-discovery';

/** Multi-provider token: the analyses registered with the application. Production registers none until M7.2 (plan D1). */
export const FINDING_ANALYSES = Symbol('FINDING_ANALYSES');

/** Injectable clock, so evaluation dates are controllable in tests. */
export const FINDINGS_CLOCK = Symbol('FINDINGS_CLOCK');
export interface FindingsClock {
  now(): Date;
}

/** Calculation attempts when an input changes while the finding is being written. */
export const MAX_COMPUTE_ATTEMPTS = 3;

/** Controlled vocabulary of insufficient-data reasons; mirrors the database check `Finding_reasons_controlled`. */
export const INSUFFICIENT_REASONS = [
  'NOT_ENOUGH_RECORDS',
  'MISSING_REQUIRED_INPUT',
  'DATA_QUALITY_TOO_LOW',
  'TIME_WINDOW_TOO_SHORT',
  'RULE_NOT_APPLICABLE',
] as const;
export type InsufficientReason = (typeof INSUFFICIENT_REASONS)[number];

/** The only classes an analytical output may have (GOV-029); a clinical conclusion is never produced here. */
export const FINDING_CONTENT_CLASSES = ['VALIDATED_CALCULATION', 'ANALYTICAL_OBSERVATION'] as const;
export type FindingContentClassName = (typeof FINDING_CONTENT_CLASSES)[number];

/** Tables whose changes mark findings stale; mirrors `femme_finding_revisioned_tables()` and `femme_finding_unrevisioned_tables()`. */
export const REVISIONED_INPUT_TABLES = [
  'Allergy', 'ContraceptionPeriod', 'CycleRecord', 'FamilyHistoryEntry', 'HealthEvent', 'HealthGoal', 'HealthProfile',
  'LaboratoryResult', 'LifestyleProfile', 'Measurement', 'MedicalCondition', 'Medication', 'MedicationDoseLog',
  'MedicationReaction', 'MedicationSchedule', 'Pregnancy', 'ReproductiveHistory', 'ReproductiveObservation', 'SymptomEntry',
  'SleepEntry', 'ActivityEntry', 'FoodEntry', 'HydrationEntry', 'WellbeingCheckIn', 'MigraineEpisode', 'PainDetail',
] as const;
export const UNREVISIONED_INPUT_TABLES = ['MedicalDocument', 'ProfileSectionAssertion', 'PeriodsStoppedStatement', 'NoHormonalMedicinesStatement'] as const;
export type InputTable = (typeof REVISIONED_INPUT_TABLES)[number] | (typeof UNREVISIONED_INPUT_TABLES)[number];

export const KEY_PATTERN = /^[a-z][a-z0-9-]{0,95}$/;
export const SUBJECT_KEY_PATTERN = /^[A-Za-z0-9_.:@/-]{0,200}$/;
export const ID_PATTERN = /^[A-Za-z0-9_.:@-]{1,200}$/;
