import { MedicationFrequencyType } from '../../generated/prisma/client.js';
import { occurrences } from '../medication-reminders/occurrences.js';
import { atLocal, type Day } from '../notifications/notification-schedule.js';

export interface CheckInShape {
  frequency: 'DAILY' | 'WEEKLY';
  /** ISO weekdays, 1 Monday to 7 Sunday; empty for daily. */
  daysOfWeek: readonly number[];
  timeOfDay: string;
  timezone: string;
  /** A calendar day, read in the schedule's own time zone. */
  startsOn: Date;
  endsOn: Date | null;
}

const dayOf = (date: Date): Day => ({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() });

/**
 * The times a check-in falls in `[from, to)` (M8.3). Pure. It uses the one day-and-time calculation of medication
 * reminders (their own time zone, correct across month ends and clock changes), with her start day beginning at midnight
 * and her end day lasting until its last minute.
 */
export function checkInTimes(schedule: CheckInShape, from: Date, to: Date): Date[] {
  return occurrences(
    {
      frequencyType: schedule.frequency === 'DAILY' ? MedicationFrequencyType.DAILY : MedicationFrequencyType.WEEKLY,
      timesOfDay: [schedule.timeOfDay],
      daysOfWeek: schedule.daysOfWeek,
      intervalDays: null,
      startsAt: atLocal(dayOf(schedule.startsOn), 0, schedule.timezone),
      endsAt: schedule.endsOn ? atLocal(dayOf(schedule.endsOn), 23 * 60 + 59, schedule.timezone) : null,
      timezone: schedule.timezone,
    },
    from,
    to,
  );
}
