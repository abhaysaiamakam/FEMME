import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { InputTable } from '../findings/findings.constants.js';

/**
 * What the data layer may read (M11.1 plan D4, D9). One entry per source table: the permission scopes it needs and the
 * **only** columns it reads. A column is here because an observation needs it; notes, descriptions, titles, instructions
 * and free-form JSON are never listed (conformance test), so they cannot reach a dataset.
 *
 * Every record table that findings may read (`findings.constants`) appears exactly once, either in READABLE_DOMAINS or in
 * UNAVAILABLE_DOMAINS, so nothing is left out silently (conformance test).
 */
export type DomainKind = 'RECORD' | 'SPAN' | 'STATE';

export interface ReadableDomain {
  key: string;
  table: InputTable;
  scopes: readonly PermissionScope[];
  kind: DomainKind;
  columns: readonly string[];
  /**
   * A detail she attached to a symptom entry (M11.5, G5): it has no date or term of its own and takes the entry's. Where
   * the entry is not used (rejected, unconfirmed or set aside), neither is the detail.
   */
  detailOf?: 'symptoms';
  /**
   * The additional purpose she must have said yes to before this domain is read (H1, ADR-117). A domain with none is read under the
   * cross-condition purpose alone. Her sleep, activity and wellbeing records are read only under her separate LIFESTYLE_INSIGHTS choice.
   */
  purpose?: AccessPurpose;
}

/** The trust columns every record carries (provenance and the revision used to trace an insight back to its record). */
const TRUST = ['id', 'revision', 'source', 'verification', 'inputChannel'] as const;

/** One partial date: the instant and the civil value, the precision, and the capture zone (ADR-046). */
const partialDate = (prefix: string): string[] => [`${prefix}At`, `${prefix}On`, `${prefix}Precision`, `${prefix}TimeZone`, `${prefix}TimeZoneSource`];
/** A partial date without a stored instant. */
const calendarDate = (prefix: string): string[] => [`${prefix}On`, `${prefix}Precision`];

export const READABLE_DOMAINS: readonly ReadableDomain[] = [
  { key: 'profile', table: 'HealthProfile', scopes: ['PROFILE'], kind: 'STATE', columns: [...TRUST, 'birthDate'] },
  { key: 'goals', table: 'HealthGoal', scopes: ['PROFILE'], kind: 'STATE', columns: [...TRUST, 'goalKey', 'status', 'createdAt'] },
  {
    key: 'conditions', table: 'MedicalCondition', scopes: ['CONDITIONS'], kind: 'SPAN',
    columns: [...TRUST, 'name', 'termVocabulary', 'termCode', 'termVersion', 'termMapping', 'status', ...partialDate('diagnosed'), ...partialDate('resolved')],
  },
  {
    key: 'symptoms', table: 'SymptomEntry', scopes: ['SYMPTOMS'], kind: 'RECORD',
    columns: [
      ...TRUST, 'conditionId', 'name', 'termVocabulary', 'termCode', 'termVersion', 'termMapping', 'severity', 'painScore',
      'painLocations', 'painLocationsVersion', ...partialDate('started'), ...partialDate('ended'),
    ],
  },
  {
    key: 'medications', table: 'Medication', scopes: ['MEDICATIONS'], kind: 'SPAN',
    columns: [
      ...TRUST, 'conditionId', 'name', 'doseAmount', 'doseUnitCode', 'doseMapping', 'routeCode', 'routeVersion', 'formCode',
      'formVersion', 'status', ...partialDate('started'), ...partialDate('ended'),
    ],
  },
  {
    key: 'medication-schedules', table: 'MedicationSchedule', scopes: ['MEDICATIONS'], kind: 'SPAN',
    columns: [...TRUST, 'medicationId', 'frequencyType', 'timesOfDay', 'daysOfWeek', 'intervalDays', 'startsAt', 'endsAt', 'timezone', 'isActive'],
  },
  {
    key: 'medication-doses', table: 'MedicationDoseLog', scopes: ['MEDICATIONS'], kind: 'RECORD',
    columns: [...TRUST, 'medicationId', 'scheduleId', 'status', 'scheduledFor', 'takenAt', 'reportedDoseAmount', 'reportedDoseUnitCode'],
  },
  {
    key: 'medication-reactions', table: 'MedicationReaction', scopes: ['MEDICATIONS'], kind: 'RECORD',
    columns: [...TRUST, 'medicationId', 'symptomEntryId', 'name', 'severity', ...partialDate('started'), ...partialDate('ended')],
  },
  {
    key: 'measurements', table: 'Measurement', scopes: ['MEASUREMENTS'], kind: 'RECORD',
    columns: [...TRUST, 'type', 'value', 'unit', 'unitCode', 'unitMapping', ...partialDate('measured'), 'pairingId', 'pairingReviewRequired'],
  },
  {
    key: 'laboratory-results', table: 'LaboratoryResult', scopes: ['LAB_RESULTS'], kind: 'RECORD',
    columns: [
      ...TRUST, 'conditionId', 'sourceDocumentId', 'testName', 'testCode', 'testVocabulary', 'testVersion', 'testLoinc', 'testMapping',
      'value', 'unit', 'unitCode', 'unitMapping', 'referenceRange', ...partialDate('collected'), ...partialDate('reported'),
    ],
  },
  {
    key: 'cycles', table: 'CycleRecord', scopes: ['REPRODUCTIVE_HEALTH'], kind: 'SPAN',
    columns: [...TRUST, 'periodStart', 'periodEnd', 'bleedingIntensity'],
  },
  {
    key: 'reproductive-observations', table: 'ReproductiveObservation', scopes: ['REPRODUCTIVE_HEALTH'], kind: 'RECORD',
    columns: [
      ...TRUST, 'cycleRecordId', 'type', 'observedOn', 'valueCode', 'numericValue', 'temperatureUnit', 'indicatorCode', 'indicatorVersion',
      'measurementMethod',
    ],
  },
  {
    key: 'reproductive-history', table: 'ReproductiveHistory', scopes: ['REPRODUCTIVE_HEALTH'], kind: 'STATE',
    columns: [...TRUST, 'menarcheAgeYears', ...calendarDate('menarche')],
  },
  {
    key: 'contraception', table: 'ContraceptionPeriod', scopes: ['REPRODUCTIVE_HEALTH'], kind: 'SPAN',
    columns: [...TRUST, 'medicationId', 'method', 'isCurrent', ...calendarDate('started'), ...calendarDate('ended')],
  },
  {
    key: 'pregnancy', table: 'Pregnancy', scopes: ['PREGNANCY'], kind: 'SPAN',
    columns: [...TRUST, 'status', ...calendarDate('started'), ...calendarDate('ended'), 'plurality', 'outcome', 'outcomeBasis', 'gestationWeeksAtEnd', 'deliveryMode'],
  },
  {
    // Titles, descriptions and the people and places named are free text and are not read: an event is its type, category and dates.
    key: 'health-events', table: 'HealthEvent', scopes: ['HEALTH_TIMELINE'], kind: 'RECORD',
    columns: [...TRUST, 'conditionId', 'type', 'category', ...partialDate('occurred'), ...partialDate('ended')],
  },
  {
    key: 'allergies', table: 'Allergy', scopes: ['ALLERGIES'], kind: 'STATE',
    columns: [...TRUST, 'substance', 'category', 'severity', 'assertion', 'assessment', 'clinicalStatus', ...calendarDate('onset')],
  },
  {
    key: 'family-history', table: 'FamilyHistoryEntry', scopes: ['FAMILY_HISTORY'], kind: 'STATE',
    columns: [...TRUST, 'relative', 'conditionText', 'onsetAgeYears'],
  },
  // M11.5 G5 (owner D5): the headaches she marked as migraine and the pain she added detail to. Only the link to the
  // entry is read: no trigger, area, note, medicine or score.
  { key: 'migraine-episodes', table: 'MigraineEpisode', scopes: ['SYMPTOMS'], kind: 'RECORD', columns: [...TRUST, 'symptomEntryId'], detailOf: 'symptoms' },
  { key: 'pain-details', table: 'PainDetail', scopes: ['SYMPTOMS'], kind: 'RECORD', columns: [...TRUST, 'symptomEntryId'], detailOf: 'symptoms' },
  // H1 (ADR-117): her own lifestyle records, only under her separate LIFESTYLE_INSIGHTS choice. Controlled columns only: no note, no name, no journal.
  {
    key: 'sleep', table: 'SleepEntry', scopes: ['LIFESTYLE'], kind: 'RECORD', purpose: 'LIFESTYLE_INSIGHTS',
    columns: [...TRUST, ...partialDate('started'), ...partialDate('ended'), 'durationMinutes', 'quality'],
  },
  {
    key: 'activity', table: 'ActivityEntry', scopes: ['LIFESTYLE'], kind: 'RECORD', purpose: 'LIFESTYLE_INSIGHTS',
    columns: [...TRUST, 'termVocabulary', 'termCode', 'termVersion', 'termMapping', ...partialDate('started'), 'durationMinutes', 'effort'],
  },
  // drinks as amounts only (no drink name): the rules read a day's total, never one glass
  {
    key: 'hydration', table: 'HydrationEntry', scopes: ['LIFESTYLE'], kind: 'RECORD', purpose: 'LIFESTYLE_INSIGHTS',
    columns: [...TRUST, 'amount', 'unitCode', 'unitMapping', ...partialDate('occurred')],
  },
  {
    key: 'wellbeing-check-ins', table: 'WellbeingCheckIn', scopes: ['WELLBEING'], kind: 'RECORD', purpose: 'LIFESTYLE_INSIGHTS',
    columns: [...TRUST, 'kind', 'rating', 'stressLevel', ...partialDate('occurred')],
  },
];

/** The scopes a health event needs beyond HEALTH_TIMELINE: an event with a reproductive category is reproductive information. */
export const REPRODUCTIVE_EVENT_SCOPE: PermissionScope = 'REPRODUCTIVE_HEALTH';

export type UnavailableReason = 'NOT_IN_VERSION_1';

/**
 * Records version 1 does not read (plan D4). Sleep, activity, food, hydration, mood and other check-ins, the journal and
 * the lifestyle profile are LIFESTYLE and WELLBEING information, which the data-use policy withholds from every processing
 * purpose (M10.1 D5); the dataset says so, per domain, and never reads them. Daily bleeding has its own reader limit (M7.4).
 * Lifting any of these needs the owner's decision, a data-use policy change, consent text and legal review; this list then
 * loses an entry and READABLE_DOMAINS gains one.
 */
export interface UnavailableDomain {
  key: string;
  scopes: readonly PermissionScope[];
  reason: UnavailableReason;
  why: string;
}

/**
 * Deliberately named by key and scope, **not by table**: the guards of M10.1 (G4) and M7.4 list the only files that may
 * name those tables, and this one only says they are not read. A conformance test (which may name them) checks that every
 * record table is either readable here, listed here by key, or not a domain at all.
 */
const LIFESTYLE_WHY = 'Lifestyle information is withheld from processing purposes (M10.1 D5).';
const WELLBEING_WHY = 'Wellbeing information is withheld from processing purposes (M10.1 D5).';

export const UNAVAILABLE_DOMAINS: readonly UnavailableDomain[] = [
  { key: 'food', scopes: ['LIFESTYLE'], reason: 'NOT_IN_VERSION_1', why: LIFESTYLE_WHY },
  { key: 'lifestyle-profile', scopes: ['LIFESTYLE'], reason: 'NOT_IN_VERSION_1', why: LIFESTYLE_WHY },
  { key: 'journal', scopes: ['WELLBEING'], reason: 'NOT_IN_VERSION_1', why: 'Journal text stays in the application (M10.1).' },
  { key: 'bleeding-days', scopes: ['REPRODUCTIVE_HEALTH'], reason: 'NOT_IN_VERSION_1', why: 'Daily bleeding has its own reader limit (M7.4).' },
];

/** Record tables the findings reader knows that are not a domain at all: documents are records of files, not observations. */
export const NOT_A_DOMAIN: readonly string[] = ['MedicalDocument', 'ProfileSectionAssertion', 'PeriodsStoppedStatement', 'NoHormonalMedicinesStatement'];

export const READABLE_BY_TABLE: ReadonlyMap<string, ReadableDomain> = new Map(READABLE_DOMAINS.map((domain) => [domain.table, domain]));

/** Every scope a version-1 dataset needs, once. */
export const READABLE_SCOPES: readonly PermissionScope[] = [...new Set(READABLE_DOMAINS.filter((domain) => !domain.purpose).flatMap((domain) => domain.scopes))].sort() as PermissionScope[];

/** The purpose her sleep, activity and wellbeing records are read under, and the scopes it covers (H1, ADR-117). */
export const LIFESTYLE_PURPOSE: AccessPurpose = 'LIFESTYLE_INSIGHTS';
export const LIFESTYLE_SCOPES: readonly PermissionScope[] = [...new Set(READABLE_DOMAINS.filter((domain) => domain.purpose === LIFESTYLE_PURPOSE).flatMap((domain) => domain.scopes))].sort() as PermissionScope[];
