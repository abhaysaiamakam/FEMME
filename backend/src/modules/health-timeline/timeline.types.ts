export enum TimelineEventType {
  HEALTH_EVENT = 'HEALTH_EVENT',
  CONDITION = 'CONDITION',
  CONDITION_RESOLVED = 'CONDITION_RESOLVED',
  SYMPTOM = 'SYMPTOM',
  SYMPTOM_ENDED = 'SYMPTOM_ENDED',
  CYCLE_RECORD = 'CYCLE_RECORD',
  CYCLE_PERIOD_ENDED = 'CYCLE_PERIOD_ENDED',
  CYCLE_PREDICTION = 'CYCLE_PREDICTION',
  REPRODUCTIVE_OBSERVATION = 'REPRODUCTIVE_OBSERVATION',
  MEDICATION = 'MEDICATION',
  MEDICATION_PRESCRIBED = 'MEDICATION_PRESCRIBED',
  MEDICATION_ENDED = 'MEDICATION_ENDED',
  MEDICATION_SCHEDULE = 'MEDICATION_SCHEDULE',
  MEDICATION_SCHEDULE_ENDED = 'MEDICATION_SCHEDULE_ENDED',
  MEDICATION_DOSE = 'MEDICATION_DOSE',
  MEDICATION_REACTION = 'MEDICATION_REACTION',
  MEDICATION_REACTION_ENDED = 'MEDICATION_REACTION_ENDED',
  MEASUREMENT = 'MEASUREMENT',
  LABORATORY_RESULT = 'LABORATORY_RESULT',
  LABORATORY_RESULT_REPORTED = 'LABORATORY_RESULT_REPORTED',
  MEDICAL_DOCUMENT = 'MEDICAL_DOCUMENT',
  MEDICAL_DOCUMENT_DATE = 'MEDICAL_DOCUMENT_DATE',
  DOCUMENT_REVIEW = 'DOCUMENT_REVIEW',
  SLEEP = 'SLEEP',
  ACTIVITY = 'ACTIVITY',
  FOOD = 'FOOD',
  HYDRATION = 'HYDRATION',
  CHECK_IN = 'CHECK_IN',
  JOURNAL = 'JOURNAL',
  BLEEDING_DAY = 'BLEEDING_DAY',
  MILESTONE = 'MILESTONE',
  MILESTONE_ENDED = 'MILESTONE_ENDED',
  APPOINTMENT = 'APPOINTMENT',
  CONTRACEPTION = 'CONTRACEPTION',
  CONTRACEPTION_ENDED = 'CONTRACEPTION_ENDED',
  ALLERGY = 'ALLERGY',
}

/**
 * Named groups of event types for the `domains` filter (M2.5). Every type is in exactly one group (tested). Estimates stay
 * opt-in: naming the reproductive group alone does not include them.
 */
export const TIMELINE_DOMAINS = {
  conditions: [TimelineEventType.CONDITION, TimelineEventType.CONDITION_RESOLVED],
  events: [TimelineEventType.HEALTH_EVENT],
  symptoms: [TimelineEventType.SYMPTOM, TimelineEventType.SYMPTOM_ENDED],
  reproductive: [
    TimelineEventType.CYCLE_RECORD, TimelineEventType.CYCLE_PERIOD_ENDED, TimelineEventType.CYCLE_PREDICTION,
    TimelineEventType.REPRODUCTIVE_OBSERVATION, TimelineEventType.BLEEDING_DAY, TimelineEventType.CONTRACEPTION,
    TimelineEventType.CONTRACEPTION_ENDED,
  ],
  milestones: [TimelineEventType.MILESTONE, TimelineEventType.MILESTONE_ENDED],
  appointments: [TimelineEventType.APPOINTMENT],
  allergies: [TimelineEventType.ALLERGY],
  medications: [
    TimelineEventType.MEDICATION, TimelineEventType.MEDICATION_PRESCRIBED, TimelineEventType.MEDICATION_ENDED,
    TimelineEventType.MEDICATION_SCHEDULE, TimelineEventType.MEDICATION_SCHEDULE_ENDED, TimelineEventType.MEDICATION_DOSE,
    TimelineEventType.MEDICATION_REACTION, TimelineEventType.MEDICATION_REACTION_ENDED,
  ],
  measurements: [TimelineEventType.MEASUREMENT],
  laboratory: [TimelineEventType.LABORATORY_RESULT, TimelineEventType.LABORATORY_RESULT_REPORTED],
  documents: [TimelineEventType.MEDICAL_DOCUMENT, TimelineEventType.MEDICAL_DOCUMENT_DATE, TimelineEventType.DOCUMENT_REVIEW],
  lifestyle: [TimelineEventType.SLEEP, TimelineEventType.ACTIVITY, TimelineEventType.FOOD, TimelineEventType.HYDRATION],
  wellbeing: [TimelineEventType.CHECK_IN, TimelineEventType.JOURNAL],
} as const satisfies Record<string, readonly TimelineEventType[]>;

export type TimelineDomain = keyof typeof TIMELINE_DOMAINS;

export interface TimelineCursor {
  /** 2: adds the precision tie-break (M1.5 stage C, plan §4.4). */
  version: 2;
  ownerId: string;
  filterKey: string;
  /** Sort key (ordering only); empty for the undated list. */
  occurredAt: string;
  precisionRank: number;
  type: TimelineEventType;
  sourceId: string;
}

export interface TimelineRow {
  sourceId: string;
  sourceType: string;
  type: TimelineEventType;
  /** Sort key: the instant, or a period start at 00:00 UTC; null when UNKNOWN. */
  occurredAt: Date | null;
  dateBasis: string;
  title: string;
  summary: string | null;
  source: string | null;
  verification: string | null;
  inputChannel: string | null;
  conditionId: string | null;
  medicationId: string | null;
  documentId: string | null;
  observationId: string | null;
  /** Revision columns of editable records; null for generated, document and review rows. */
  revision: number | null;
  lastCorrectedAt: Date | null;
  /** Partial date of the item (plan §4): precision, civil date, capture zone. */
  datePrecision: 'DATETIME' | 'DAY' | 'MONTH' | 'YEAR' | 'UNKNOWN';
  dateOn: Date | null;
  dateTimeZone: string | null;
  dateTimeZoneSource: 'REQUEST' | 'PREFERENCE' | 'NOT_CAPTURED' | null;
  precisionRank: number;
  dateMatch: 'CERTAIN' | 'POSSIBLE';
}
