/**
 * When a notification is due (M8.1; INT-006, NOT-010; D4, D5). Pure and deterministic: the same inputs give the same time.
 * Security notices never come through here: they are due at once.
 */
export interface QuietHours {
  enabled: boolean;
  /** `HH:MM` in her time zone. A start later than the end means the quiet time crosses midnight. */
  start: string;
  end: string;
}

export const DEFAULT_QUIET_HOURS: QuietHours = { enabled: true, start: '21:00', end: '08:00' };
export const DEFAULT_DAILY_LIMIT = 5;
/** Far more days than any backlog should need; a guard, not a rule. */
const MAX_DAYS = 366;

export interface Day {
  year: number;
  month: number;
  day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
/** What her clock shows at an instant. */
export function local(instant: Date, timeZone: string): Day & { minutes: number } {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((part) => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, minutes: parts.hour * 60 + parts.minute };
}

const wallClock = (value: Day & { minutes: number }) => Date.UTC(value.year, value.month - 1, value.day, 0, value.minutes);

/**
 * The instant at which her clock shows `minutes` on `day`. A time skipped by a daylight-saving jump becomes the moment
 * just after it; a time that happens twice is the first of the two.
 */
export function atLocal(day: Day, minutes: number, timeZone: string): Date {
  const wanted = wallClock({ ...day, minutes });
  const offsets = [-86_400_000, 0, 86_400_000].map((shift) => wallClock(local(new Date(wanted + shift), timeZone)) - (wanted + shift));
  const candidates = [...new Set(offsets)].map((offset) => wanted - offset).sort((a, b) => a - b);
  const exact = candidates.find((candidate) => wallClock(local(new Date(candidate), timeZone)) === wanted);
  return new Date(exact ?? candidates[candidates.length - 1]);
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const nextDay = (day: Day): Day => {
  const next = new Date(Date.UTC(day.year, day.month - 1, day.day + 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
};

/** The same instant, or the end of the quiet time it falls into. */
export function afterQuietHours(instant: Date, quiet: QuietHours, timeZone: string): Date {
  if (!quiet.enabled || quiet.start === quiet.end) return instant;
  const now = local(instant, timeZone);
  const start = minutesOf(quiet.start);
  const end = minutesOf(quiet.end);
  const crossesMidnight = start > end;
  const isQuiet = crossesMidnight ? now.minutes >= start || now.minutes < end : now.minutes >= start && now.minutes < end;
  if (!isQuiet) return instant;
  return atLocal(crossesMidnight && now.minutes >= start ? nextDay(now) : now, end, timeZone);
}

/** The bounds of the local day an instant falls on. */
export function localDay(instant: Date, timeZone: string): { from: Date; to: Date } {
  const day = local(instant, timeZone);
  return { from: atLocal(day, 0, timeZone), to: atLocal(nextDay(day), 0, timeZone) };
}

/**
 * When a non-security notification is due: not before her snooze ends, outside her quiet hours, and on a day that still
 * has room under her limit. Beyond the limit it waits for the next day, from the hour her quiet time ends.
 */
export async function dueAt(input: {
  now: Date;
  timeZone: string;
  quiet: QuietHours;
  snoozedUntil: Date | null;
  dailyLimit: number;
  countBetween: (from: Date, to: Date) => Promise<number>;
}): Promise<Date> {
  const { timeZone, quiet } = input;
  let candidate = input.snoozedUntil && input.snoozedUntil > input.now ? input.snoozedUntil : input.now;
  for (let days = 0; days < MAX_DAYS; days += 1) {
    candidate = afterQuietHours(candidate, quiet, timeZone);
    const day = localDay(candidate, timeZone);
    if ((await input.countBetween(day.from, day.to)) < input.dailyLimit) return candidate;
    candidate = atLocal(nextDay(local(candidate, timeZone)), minutesOf(quiet.end), timeZone);
  }
  return candidate;
}
