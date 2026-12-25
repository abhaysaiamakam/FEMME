import { PREGNANCY_DATING_RULES, STANDARD_MARKERS } from './pregnancy-dating-rules.js';
import { daysBetween, governingEntry, type DatingBasis } from './pregnancy-dating-validation.js';

/**
 * The week, trimester and due date worked out from what she entered (M12.2 stage B, AC1 to AC4). Pure: no database, no clock. A day
 * is a YYYY-MM-DD string and `today` is the day it is worked out for. Every clinical number comes from the draft rules file; each
 * answer carries the method in words, the basis, and that it is an estimate. Nothing re-dates a pregnancy: the governing entry is
 * the one she (or her clinician) gave, and any other basis is only compared with it.
 */
export interface SummaryEntry {
  id: string;
  basis: DatingBasis;
  basisDate: string;
  ageDays: number | null;
  createdAt: string;
}

const { gestationDaysFromLastPeriod, gestationDaysFromFertilisation, secondTrimesterFromDay, thirdTrimesterFromDay, beyondUsualFromDay, discrepancyBands } = PREGNANCY_DATING_RULES.values;

export const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The day the pregnancy counts from (day 0): the first day of the last period, or what the basis implies it was. */
export function dayZeroOf(entry: Pick<SummaryEntry, 'basis' | 'basisDate' | 'ageDays'>): string {
  switch (entry.basis) {
    case 'LAST_PERIOD':
      return entry.basisDate;
    case 'ULTRASOUND':
      return addDays(entry.basisDate, -entry.ageDays!);
    case 'IVF_TRANSFER':
      // fertilisation falls this many days after day 0; the embryo was already its age at transfer
      return addDays(entry.basisDate, -(gestationDaysFromLastPeriod.value - gestationDaysFromFertilisation.value + entry.ageDays!));
    case 'CLINICIAN_DUE_DATE':
      return addDays(entry.basisDate, -gestationDaysFromLastPeriod.value);
  }
}

export const dueDateOf = (entry: Pick<SummaryEntry, 'basis' | 'basisDate' | 'ageDays'>): string => addDays(dayZeroOf(entry), gestationDaysFromLastPeriod.value);
export const weeksAndDays = (totalDays: number) => ({ weeks: Math.floor(totalDays / 7), days: totalDays % 7 });
export const trimesterOf = (totalDays: number): 1 | 2 | 3 => (totalDays < secondTrimesterFromDay.value ? 1 : totalDays < thirdTrimesterFromDay.value ? 2 : 3);

/** How it was worked out, in words, from the rules in force. */
export function methodOf(entry: Pick<SummaryEntry, 'basis' | 'ageDays'>): string {
  const length = gestationDaysFromLastPeriod.value;
  switch (entry.basis) {
    case 'LAST_PERIOD':
      return `Counted from the first day of your last period; the due date is ${length} days after it.`;
    case 'ULTRASOUND':
      return `Counted from the age your scan gave (${entry.ageDays} days) on the day of the scan; the due date is when that age reaches ${length} days.`;
    case 'IVF_TRANSFER':
      return `Counted from your embryo transfer, taking the embryo's age (${entry.ageDays} days) and ${gestationDaysFromFertilisation.value} days from fertilisation to the due date.`;
    case 'CLINICIAN_DUE_DATE':
      return 'The due date your clinician gave. It is used as given, and it governs while it is the latest you recorded.';
  }
}

export type DatingState = 'NO_BASIS' | 'DATED';

export interface DatingSummary {
  state: DatingState;
  governing: null | { id: string; basis: DatingBasis; basisDate: string; ageDays: number | null; fromClinician: boolean };
  gestationalAge: null | { totalDays: number; weeks: number; days: number };
  trimester: null | 1 | 2 | 3;
  estimatedDueDate: string | null;
  beyondUsualLength: boolean;
  method: string | null;
  markers: Array<{ atDay: number; atWeeks: number; label: string; reached: boolean }>;
  otherBases: Array<{ id: string; basis: DatingBasis; estimatedDueDate: string; differenceDays: number; noted: boolean }>;
}

export function summariseDating(entries: readonly SummaryEntry[], today: string): DatingSummary {
  const governing = governingEntry(entries);
  if (!governing) {
    return { state: 'NO_BASIS', governing: null, gestationalAge: null, trimester: null, estimatedDueDate: null, beyondUsualLength: false, method: null, markers: [], otherBases: [] };
  }
  const total = daysBetween(dayZeroOf(governing), today);
  const due = dueDateOf(governing);
  const band = discrepancyBands.value.find((candidate) => candidate.upToDays === null || total <= candidate.upToDays)!;
  return {
    state: 'DATED',
    governing: { id: governing.id, basis: governing.basis, basisDate: governing.basisDate, ageDays: governing.ageDays, fromClinician: governing.basis === 'CLINICIAN_DUE_DATE' },
    gestationalAge: { totalDays: total, ...weeksAndDays(total) },
    trimester: trimesterOf(total),
    estimatedDueDate: due,
    beyondUsualLength: total >= beyondUsualFromDay.value,
    method: methodOf(governing),
    markers: STANDARD_MARKERS.map((marker) => ({ atDay: marker.atDay, atWeeks: marker.atDay / 7, label: marker.label, reached: total >= marker.atDay })),
    otherBases: entries
      .filter((entry) => entry.id !== governing.id)
      .map((entry) => {
        const other = dueDateOf(entry);
        const difference = daysBetween(due, other);
        return { id: entry.id, basis: entry.basis, estimatedDueDate: other, differenceDays: difference, noted: Math.abs(difference) > band.moreThanDays };
      }),
  };
}

/** Today's date where she is: her own zone if she set one, else the default. */
export function todayIn(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
