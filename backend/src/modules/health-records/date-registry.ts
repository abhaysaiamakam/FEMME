/**
 * What every date of a health record is (M2.8 stage A; HDF-029, HDF-017, ADR-046). Every date-time column of every
 * health record belongs to exactly one logical date with one class, and a conformance test fails when a column has none.
 *
 * - PARTIAL: something she recalls, which may be known only to a day, month, year or not at all (ADR-046).
 * - CALENDAR_DAY: a civil day by design (ADR-009).
 * - EXACT: an instant by nature (logged at the time, or a plan she configures).
 * - SYSTEM: written by the server, never recalled.
 */
export type DateClass = 'PARTIAL' | 'CALENDAR_DAY' | 'EXACT' | 'SYSTEM';

/**
 * START: when something began (a null never means anything but "no date"). END: when it ended, where a null means it has
 * **not ended**, never that the date is unknown. POINT: a single moment.
 */
export type DateRole = 'START' | 'END' | 'POINT';

export interface DateDeclaration {
  class: DateClass;
  role: DateRole;
  /** The schema columns that hold this one date. */
  columns: readonly string[];
  /** Why it is not partial; required for every class but PARTIAL. */
  reason?: string;
  /** PARTIAL only: ADR-046 columns exist today, or the M2.8 stage that adds them. */
  status?: 'IMPLEMENTED' | 'STAGE_B' | 'STAGE_C' | 'STAGE_D';
}

/** Server-written bookkeeping present on many records; SYSTEM everywhere, declared once. */
export const BOOKKEEPING_DATE_COLUMNS: readonly string[] = ['createdAt', 'updatedAt', 'lastCorrectedAt'];

const partial = (role: DateRole, status: NonNullable<DateDeclaration['status']>, ...columns: string[]): DateDeclaration => ({ class: 'PARTIAL', role, columns, status });
const fixed = (type: Exclude<DateClass, 'PARTIAL'>, role: DateRole, reason: string, ...columns: string[]): DateDeclaration => ({ class: type, role, columns, reason });

export const DATE_REGISTRY: Readonly<Record<string, Readonly<Record<string, DateDeclaration>>>> = {
  HealthProfile: {
    birthDate: fixed('CALENDAR_DAY', 'POINT', 'Her date of birth: a full civil day (M1.5).', 'birthDate'),
    dateOfBirth: fixed('SYSTEM', 'POINT', 'Frozen legacy column, read-only, replaced by birthDate (ADR-048); never written by a request.', 'dateOfBirth'),
  },
  MedicalCondition: {
    diagnosed: partial('START', 'IMPLEMENTED', 'diagnosedAt', 'diagnosedOn'),
    resolved: partial('END', 'IMPLEMENTED', 'resolvedAt', 'resolvedOn'),
  },
  HealthEvent: {
    occurred: partial('START', 'IMPLEMENTED', 'occurredAt', 'occurredOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedAt', 'endedOn'),
  },
  SymptomEntry: {
    started: partial('START', 'IMPLEMENTED', 'startedAt', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedAt', 'endedOn'),
  },
  SleepEntry: {
    started: partial('START', 'IMPLEMENTED', 'startedAt', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedAt', 'endedOn'),
  },
  ActivityEntry: {
    started: partial('START', 'IMPLEMENTED', 'startedAt', 'startedOn'),
  },
  FoodEntry: {
    occurred: partial('POINT', 'IMPLEMENTED', 'occurredAt', 'occurredOn'),
  },
  HydrationEntry: {
    occurred: partial('POINT', 'IMPLEMENTED', 'occurredAt', 'occurredOn'),
  },
  WellbeingCheckIn: {
    occurred: partial('POINT', 'IMPLEMENTED', 'occurredAt', 'occurredOn'),
  },
  JournalEntry: {
    occurred: partial('POINT', 'IMPLEMENTED', 'occurredAt', 'occurredOn'),
  },
  // M10.3: neither holds a date of its own (the headache and the dose do).
  MigraineEpisode: {},
  SkinHairDetail: {},
  PainDetail: {},
  PainDetailMedicine: {},
  MigraineEpisodeMedicine: {},
  TryingPeriod: {
    started: fixed('CALENDAR_DAY', 'START', 'The day she says she started trying (M7.5).', 'startedOn'),
    ended: fixed('CALENDAR_DAY', 'END', 'The day she says she paused or stopped (M7.5).', 'endedOn'),
  },
  PregnancyPhoto: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day she says a pregnancy photograph is of (M12.2).', 'day'),
  },
  PregnancyBodyChange: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day she says her body changed in this way (M12.2).', 'day'),
  },
  PlanItem: {},
  AppointmentNote: {},
  Appointment: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day of an appointment, as she or the clinic gave it (H3).', 'day'),
  },
  MovementSession: {
    startedAt: fixed('EXACT', 'START', 'Logged at the time she begins counting (H3).', 'startedAt'),
    endedAt: fixed('EXACT', 'END', 'Logged when she stops counting; null means not ended (H3).', 'endedAt'),
  },
  FeedingEntry: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day of a feed, as she gave it (H3 stage C).', 'day'),
  },
  Contraction: {
    startedAt: fixed('EXACT', 'START', 'Logged when a contraction begins (H3).', 'startedAt'),
    endedAt: fixed('EXACT', 'END', 'Logged when it ends; null means not ended (H3).', 'endedAt'),
  },
  PregnancyMilestone: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day she says a pregnancy milestone happened (M12.2).', 'day'),
  },
  PregnancyDating: {
    basis: fixed('CALENDAR_DAY', 'POINT', 'The date her basis for dating rests on: a last period, a scan, a transfer or a due date (M12.2).', 'basisDate'),
  },
  LifeStageEntry: {
    effective: fixed('CALENDAR_DAY', 'START', 'The day she says a stage began, if she says (M12.1).', 'effectiveOn'),
    confirmed: fixed('SYSTEM', 'POINT', 'When she confirmed the stage: written by the server, set once and never changed (M12.1).', 'confirmedAt'),
  },
  PregnancyTest: {
    day: fixed('CALENDAR_DAY', 'POINT', 'The day of the test, as she records it (M7.5).', 'day'),
  },
  AttemptDay: {
    day: fixed('CALENDAR_DAY', 'POINT', 'A day in her optional attempts log (M7.5, D6).', 'day'),
  },
  PmddDay: {
    day: fixed('CALENDAR_DAY', 'POINT', 'Her entry is for a calendar day she names, one per day (M10.8).', 'day'),
  },
  NoHormonalMedicinesStatement: {},
  PeriodsStoppedStatement: {
    lastPeriod: fixed('CALENDAR_DAY', 'POINT', 'The day of her last period as she states it (M11.6 amendment 1).', 'lastPeriodOn'),
  },
  BleedingDay: {
    day: fixed('CALENDAR_DAY', 'POINT', 'Bleeding is recorded for a calendar day, one entry per day (ADR-009).', 'day'),
  },
  CycleRecord: {
    periodStart: fixed('CALENDAR_DAY', 'START', 'A period starts on a day; cycle predictions depend on exact days (ADR-009).', 'periodStart'),
    periodEnd: fixed('CALENDAR_DAY', 'END', 'A period ends on a day (ADR-009).', 'periodEnd'),
  },
  CyclePrediction: {
    predictedDate: fixed('CALENDAR_DAY', 'POINT', 'A system estimate of a day.', 'predictedDate'),
    generatedAt: fixed('SYSTEM', 'POINT', 'When the system calculated the estimate.', 'generatedAt'),
  },
  Medication: {
    prescribed: partial('POINT', 'IMPLEMENTED', 'prescribedAt', 'prescribedOn'),
    started: partial('START', 'IMPLEMENTED', 'startedAt', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedAt', 'endedOn'),
  },
  MedicationSchedule: {
    starts: fixed('EXACT', 'START', 'A reminder plan she configures; occurrences are computed from it (D4).', 'startsAt'),
    ends: fixed('EXACT', 'END', 'The end of that plan (D4).', 'endsAt'),
  },
  MedicationDoseLog: {
    scheduledFor: fixed('EXACT', 'POINT', 'The scheduled occurrence, computed from the plan (D4).', 'scheduledFor'),
    taken: fixed('EXACT', 'POINT', 'A dose logged as it is taken (D4).', 'takenAt'),
    recorded: fixed('SYSTEM', 'POINT', 'When the log was saved.', 'recordedAt'),
  },
  MedicationReaction: {
    started: partial('START', 'IMPLEMENTED', 'startedAt', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedAt', 'endedOn'),
    reported: fixed('SYSTEM', 'POINT', 'When she reported it; set by the server.', 'reportedAt'),
  },
  Measurement: {
    measured: partial('POINT', 'IMPLEMENTED', 'measuredAt', 'measuredOn'),
  },
  MedicalDocument: {
    document: partial('POINT', 'IMPLEMENTED', 'documentDate', 'documentOn'),
    uploaded: fixed('SYSTEM', 'POINT', 'When the file was uploaded.', 'uploadedAt'),
  },
  LaboratoryResult: {
    collected: partial('START', 'IMPLEMENTED', 'collectedAt', 'collectedOn'),
    reported: partial('POINT', 'IMPLEMENTED', 'reportedAt', 'reportedOn'),
  },
  ReproductiveObservation: {
    observedOn: fixed('CALENDAR_DAY', 'POINT', 'An observation belongs to a day; fertility estimates depend on it.', 'observedOn'),
    observed: fixed('EXACT', 'POINT', 'The optional clock time of a day already recorded.', 'observedAt'),
  },
  ReproductiveHistory: {
    menarche: partial('POINT', 'IMPLEMENTED', 'menarcheOn'),
  },
  Pregnancy: {
    started: partial('START', 'IMPLEMENTED', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedOn'),
  },
  ContraceptionPeriod: {
    started: partial('START', 'IMPLEMENTED', 'startedOn'),
    ended: partial('END', 'IMPLEMENTED', 'endedOn'),
  },
  Allergy: {
    assessed: partial('POINT', 'IMPLEMENTED', 'assessedOn'),
    onset: partial('START', 'IMPLEMENTED', 'onsetOn'),
  },
  FamilyHistoryEntry: {},
  LifestyleProfile: {},
  HealthGoal: {
    achieved: fixed('SYSTEM', 'POINT', 'Set by the server when she marks a goal achieved.', 'achievedAt'),
    archived: fixed('SYSTEM', 'POINT', 'Set by the server when a goal is archived.', 'archivedAt'),
  },
  ProfileSectionAssertion: {
    asserted: fixed('SYSTEM', 'POINT', 'When she made the statement; set by the server.', 'assertedAt'),
    superseded: fixed('SYSTEM', 'POINT', 'When a later statement replaced it.', 'supersededAt'),
  },
};
