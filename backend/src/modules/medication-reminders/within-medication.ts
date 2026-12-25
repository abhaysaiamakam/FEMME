import { certainlyAfter, certainlyBefore, storedDate } from '../health-records/record-dates.js';

/**
 * Whether a time can be one of the medicine's own: not certainly before its start or after its end. The same rule the
 * dose log applies, so nothing is reminded that could not then be recorded.
 */
export function withinMedication(time: Date, medication: Record<string, unknown>): boolean {
  return !certainlyBefore(time, storedDate(medication, 'started')) && !certainlyAfter(time, storedDate(medication, 'ended'));
}
