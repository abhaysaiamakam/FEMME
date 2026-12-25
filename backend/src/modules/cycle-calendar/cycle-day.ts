/**
 * The cycle day of a date (M7.4, D3, D4): counted from her **recorded** period starts, never stored, no cycle length,
 * phase length or other constant involved. Pure: no clock, no database.
 *
 * `cycleDay` = days since the latest recorded start on or before the date, plus one. When there is none to give, a
 * reason says why:
 * - the date is not a single day (only a month, a year, or unknown);
 * - it is before her first recorded period;
 * - it is after her today: counting forward would assume no period will come in between;
 * - it falls in the open cycle while a pregnancy is recorded as ongoing (the DD-016 interim; DD-016 stays open).
 *
 * A period dated after her today has not happened: it never makes a cycle complete.
 */
import type { PartialDate } from '../health-records/partial-date.js';

export interface RecordedStart {
  recordId: string;
  /** YYYY-MM-DD */
  start: string;
}

export type NoCycleDayReason = 'DATE_NOT_A_DAY' | 'BEFORE_FIRST_RECORDED_PERIOD' | 'AFTER_TODAY' | 'PREGNANCY_ONGOING';

export type CycleDay =
  | { cycleDay: number; periodRecordId: string; periodStart: string; cycleComplete: boolean; reason: null }
  | { cycleDay: null; periodRecordId: null; periodStart: null; cycleComplete: null; reason: NoCycleDayReason };

const DAY_MS = 86_400_000;
const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

const none = (reason: NoCycleDayReason): CycleDay => ({ cycleDay: null, periodRecordId: null, periodStart: null, cycleComplete: null, reason });

/**
 * Prepares the lookup for one set of records, so that a whole calendar window costs a binary search per day. Two records
 * with the same start count once: the one with the smaller id is named, so the answer does not depend on record order.
 */
export function cycleDayCounter(starts: readonly RecordedStart[], context: { today: string; pregnancyOngoing: boolean }): (date: string | null) => CycleDay {
  const ordered: RecordedStart[] = [];
  for (const item of starts.filter((start) => start.start <= context.today).sort((a, b) => (a.start === b.start ? (a.recordId < b.recordId ? -1 : 1) : a.start < b.start ? -1 : 1))) {
    if (ordered[ordered.length - 1]?.start !== item.start) ordered.push(item);
  }

  return (date) => {
    if (date === null) return none('DATE_NOT_A_DAY');
    // the last start on or before the date
    let low = 0;
    let high = ordered.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ordered[middle].start <= date) low = middle + 1;
      else high = middle;
    }
    if (low === 0) return none('BEFORE_FIRST_RECORDED_PERIOD');
    if (date > context.today) return none('AFTER_TODAY');
    const found = ordered[low - 1];
    const cycleComplete = low < ordered.length;
    if (!cycleComplete && context.pregnancyOngoing) return none('PREGNANCY_ONGOING');
    return { cycleDay: dayNumber(date) - dayNumber(found.start) + 1, periodRecordId: found.recordId, periodStart: found.start, cycleComplete, reason: null };
  };
}

/** The calendar day of an instant in a time zone; null for a zone the runtime does not know. */
function dayInZone(epochMs: number, zone: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(epochMs));
  } catch {
    return null;
  }
}

/**
 * The single calendar day a recorded date stands for, or null when it is not one day. A day is itself; an exact time is
 * placed in the zone it was captured in, else her preference, else UTC.
 */
export function calendarDayOf(date: PartialDate | null, preferenceZone: string | null): string | null {
  if (!date) return null;
  const value = date.serialize();
  if (value.precision === 'DAY') return value.value;
  if (value.precision !== 'DATETIME') return null;
  const epochMs = Date.parse(value.value);
  return (
    (value.timeZone ? dayInZone(epochMs, value.timeZone) : null) ??
    (preferenceZone ? dayInZone(epochMs, preferenceZone) : null) ??
    value.value.slice(0, 10)
  );
}
