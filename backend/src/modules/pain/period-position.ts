/**
 * Whether a day fell during a period, from her recorded periods only (M10.6, D4; CND-END-005, 006). It never guesses:
 * OUTSIDE is said only for a day between a period that has an end and a later recorded period.
 */
export type PeriodPosition = 'DURING' | 'OUTSIDE' | 'UNKNOWN';

export interface RecordedPeriod {
  /** YYYY-MM-DD */
  start: string;
  end: string | null;
}

export function periodPosition(day: string | null, periods: readonly RecordedPeriod[]): PeriodPosition {
  if (!day) return 'UNKNOWN';
  if (periods.some((period) => period.start === day || (period.start < day && period.end !== null && day <= period.end))) return 'DURING';
  const before = periods.filter((period) => period.start < day).sort((a, b) => (a.start < b.start ? 1 : -1))[0];
  const later = periods.some((period) => period.start > day);
  // Without an end for the period before, or a period after, the day could belong to bleeding she did not record.
  return before && before.end !== null && later ? 'OUTSIDE' : 'UNKNOWN';
}
