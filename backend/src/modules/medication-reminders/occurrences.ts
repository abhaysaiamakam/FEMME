import { MedicationFrequencyType } from '../../generated/prisma/client.js';
import { atLocal, local, type Day } from '../notifications/notification-schedule.js';

export interface ScheduleShape {
  frequencyType: MedicationFrequencyType;
  timesOfDay: readonly string[];
  /** ISO weekdays, 1 Monday to 7 Sunday. */
  daysOfWeek: readonly number[];
  intervalDays: number | null;
  startsAt: Date;
  endsAt: Date | null;
  timezone: string;
}

const DAY_MS = 86_400_000;
const dayNumber = (day: Day) => Math.floor(Date.UTC(day.year, day.month - 1, day.day) / DAY_MS);
const dayFrom = (number: number): Day => {
  const date = new Date(number * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
};
const isoWeekday = (number: number) => ((new Date(number * DAY_MS).getUTCDay() + 6) % 7) + 1;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The scheduled times in `[from, to)` (M8.2, MED-030). Pure: the schedule's own time zone, its own start and end, and
 * nothing else. A time skipped by a clock change comes just after it; a time that happens twice is taken once.
 * "Once" is the start itself; "as needed" has no times.
 */
export function occurrences(schedule: ScheduleShape, from: Date, to: Date): Date[] {
  const begin = new Date(Math.max(from.getTime(), schedule.startsAt.getTime()));
  const inRange = (instant: Date) => instant >= begin && instant < to && (!schedule.endsAt || instant <= schedule.endsAt);

  if (schedule.frequencyType === MedicationFrequencyType.AS_NEEDED) return [];
  if (schedule.frequencyType === MedicationFrequencyType.ONCE) return inRange(schedule.startsAt) ? [schedule.startsAt] : [];
  if (begin >= to) return [];

  const anchor = dayNumber(local(schedule.startsAt, schedule.timezone));
  const wanted = (number: number) => {
    switch (schedule.frequencyType) {
      case MedicationFrequencyType.DAILY:
        return true;
      case MedicationFrequencyType.WEEKLY:
      case MedicationFrequencyType.SELECTED_DAYS:
        return schedule.daysOfWeek.includes(isoWeekday(number));
      case MedicationFrequencyType.EVERY_N_DAYS:
        return Boolean(schedule.intervalDays) && number >= anchor && (number - anchor) % schedule.intervalDays! === 0;
      default:
        return false;
    }
  };

  const found = new Set<number>();
  // A day either side, since the local day and the day in UTC differ.
  const last = dayNumber(local(to, schedule.timezone)) + 1;
  for (let number = dayNumber(local(begin, schedule.timezone)) - 1; number <= last; number += 1) {
    if (!wanted(number)) continue;
    for (const time of schedule.timesOfDay) {
      if (!TIME.test(time)) continue;
      const instant = atLocal(dayFrom(number), Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), schedule.timezone);
      if (inRange(instant)) found.add(instant.getTime());
    }
  }
  return [...found].sort((a, b) => a - b).map((value) => new Date(value));
}
