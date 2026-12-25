import { PREGNANCY_DATING_RULES } from './pregnancy-dating-rules.js';

/**
 * Whether a dating entry is plausible (M12.2 plan §4, AC5), kept free of the database. A day is a YYYY-MM-DD string and `today`
 * is the day it is checked on. Nothing here corrects a date: a bad one is refused with the reason, never changed.
 */
export type DatingBasis = 'LAST_PERIOD' | 'ULTRASOUND' | 'IVF_TRANSFER' | 'CLINICIAN_DUE_DATE';
export interface DatingInput {
  basis: DatingBasis;
  basisDate: string;
  ageDays: number | null;
}
export type DatingProblem =
  | 'AGE_NOT_ALLOWED' | 'AGE_REQUIRED' | 'AGE_OUT_OF_RANGE' | 'DATE_IN_FUTURE' | 'DATE_TOO_FAR_BACK' | 'DUE_DATE_TOO_EARLY' | 'DUE_DATE_TOO_LATE' | 'EMBRYO_AGE_NOT_ACCEPTED';

const DAY_MS = 86_400_000;
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

const { implausibleFromDay, dueDateDaysBeforeToday, embryoAgeDays } = PREGNANCY_DATING_RULES.values;

export function datingProblem(input: DatingInput, today: string): DatingProblem | null {
  const needsAge = input.basis === 'ULTRASOUND' || input.basis === 'IVF_TRANSFER';
  if (!needsAge && input.ageDays !== null) return 'AGE_NOT_ALLOWED';
  if (needsAge && input.ageDays === null) return 'AGE_REQUIRED';
  const sinceBasis = daysBetween(input.basisDate, today);
  if (input.basis === 'CLINICIAN_DUE_DATE') {
    if (sinceBasis > dueDateDaysBeforeToday.value) return 'DUE_DATE_TOO_EARLY';
    // a due date further ahead than the length of a pregnancy would put day 0 in the future
    if (-sinceBasis > PREGNANCY_DATING_RULES.values.gestationDaysFromLastPeriod.value) return 'DUE_DATE_TOO_LATE';
    return null;
  }
  if (sinceBasis < 0) return 'DATE_IN_FUTURE';
  if (input.basis === 'IVF_TRANSFER' && (input.ageDays! < embryoAgeDays.min || input.ageDays! > embryoAgeDays.max)) return 'EMBRYO_AGE_NOT_ACCEPTED';
  if (input.basis === 'ULTRASOUND' && input.ageDays! > implausibleFromDay.value) return 'AGE_OUT_OF_RANGE';
  // the age the entry implies today, from day 0 of the pregnancy
  const impliedToday = input.basis === 'LAST_PERIOD' ? sinceBasis : input.basis === 'ULTRASOUND' ? input.ageDays! + sinceBasis : PREGNANCY_DATING_RULES.values.gestationDaysFromLastPeriod.value - PREGNANCY_DATING_RULES.values.gestationDaysFromFertilisation.value + input.ageDays! + sinceBasis;
  return impliedToday >= implausibleFromDay.value ? 'DATE_TOO_FAR_BACK' : null;
}

export interface DatedEntry {
  id: string;
  basis: DatingBasis;
  /** When she made the entry, as an ISO time; the latest governs when no clinician's due date exists. */
  createdAt: string;
}

/**
 * Which entry governs (D4): the most recent clinician's due date she gave, otherwise her most recent entry. Read, never stored, so
 * that it cannot drift. FEMME never picks between a scan and a later one by itself.
 */
export function governingEntry<T extends DatedEntry>(entries: readonly T[]): T | null {
  const latest = (items: readonly T[]) => [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1))[0] ?? null;
  const clinician = entries.filter((entry) => entry.basis === 'CLINICIAN_DUE_DATE');
  return clinician.length > 0 ? latest(clinician) : latest(entries);
}
