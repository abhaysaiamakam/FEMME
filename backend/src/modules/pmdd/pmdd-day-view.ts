import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import type { PmddDay, Prisma } from '../../generated/prisma/client.js';
import { withRevisionMarker } from '../health-records/record-markers.js';

export const PMDD_ITEMS = ['irritability', 'anxiety', 'lowMood', 'dayAffected', 'lifeAffected'] as const;
export type PmddItem = (typeof PMDD_ITEMS)[number];
export const NOT_SAID = 'NOT_SAID';

const DAY_MS = 86_400_000;

export interface CyclePlace {
  /** The first day of the recorded period she was counted from, or null when none is on or before the day. */
  periodStartedOn: string | null;
  cycleDay: number | null;
  /** Only when a later period is recorded. */
  daysBeforeNextPeriod: number | null;
}

/** Where a day falls, from the periods she recorded and nothing else: no estimate, average or prediction (C1 to C5). */
export function cyclePlace(day: Date, starts: readonly Date[]): CyclePlace {
  const at = day.getTime();
  let start: number | null = null;
  let next: number | null = null;
  for (const value of starts) {
    const time = value.getTime();
    if (time <= at) start = start === null || time > start ? time : start;
    else next = next === null || time < next ? time : next;
  }
  if (start === null) return { periodStartedOn: null, cycleDay: null, daysBeforeNextPeriod: null };
  return {
    periodStartedOn: serializeCalendarDate(new Date(start))!,
    cycleDay: Math.round((at - start) / DAY_MS) + 1,
    daysBeforeNextPeriod: next === null ? null : Math.round((next - at) / DAY_MS),
  };
}

export async function periodStarts(tx: Prisma.TransactionClient, userId: string): Promise<Date[]> {
  // A period set aside as a duplicate is not a cycle (M2.4).
  const rows = await tx.cycleRecord.findMany({ where: { userId, duplicateOfId: null }, select: { periodStart: true } });
  return rows.map((row) => row.periodStart);
}

/** Her entry as she is sent it: her own words for each level, never a number (R1, R2), and which kind of record it is (P7). */
export function pmddDayResponse(row: PmddDay, starts: readonly Date[]) {
  const ratings = Object.fromEntries(PMDD_ITEMS.map((item) => [item, row[item] ?? NOT_SAID])) as Record<PmddItem, string>;
  return {
    ...withRevisionMarker({ ...row, day: serializeCalendarDate(row.day)! }),
    ...ratings,
    kind: 'PRIVATE_DAILY_ENTRY' as const,
    sharing: 'NEVER' as const,
    cycle: cyclePlace(row.day, starts),
    cycleBasis: 'FROM_RECORDED_PERIODS_ONLY_A_PERIOD_MAY_NOT_BE_RECORDED' as const,
  };
}

/** Her entries grouped by the recorded period each one was counted from (CND-PMD-010). No cycle is estimated. */
export function byCycle(items: ReadonlyArray<{ day: string; cycle: CyclePlace }>) {
  const cycles = new Map<string | null, { periodStartedOn: string | null; daysRecorded: number; firstDay: string; lastDay: string }>();
  for (const { day, cycle } of items) {
    const found = cycles.get(cycle.periodStartedOn);
    if (!found) cycles.set(cycle.periodStartedOn, { periodStartedOn: cycle.periodStartedOn, daysRecorded: 1, firstDay: day, lastDay: day });
    else {
      found.daysRecorded += 1;
      if (day < found.firstDay) found.firstDay = day;
      if (day > found.lastDay) found.lastDay = day;
    }
  }
  return [...cycles.values()];
}

/** Her daily entries in a range, newest first. Owner only: callers pass the signed-in account. */
export async function pmddDays(tx: Prisma.TransactionClient, userId: string, range: { from?: string; to?: string; before?: string }, limit: number) {
  const day: Prisma.DateTimeFilter = {
    ...(range.from ? { gte: parseCalendarDate(range.from, 'from')! } : {}),
    ...(range.to ? { lte: parseCalendarDate(range.to, 'to')! } : {}),
    ...(range.before ? { lt: parseCalendarDate(range.before, 'before')! } : {}),
  };
  const where = { userId, ...(Object.keys(day).length ? { day } : {}) };
  const total = await tx.pmddDay.count({ where });
  const rows = await tx.pmddDay.findMany({ where, orderBy: { day: 'desc' }, take: limit });
  const starts = await periodStarts(tx, userId);
  return { total, items: rows.map((row) => pmddDayResponse(row, starts)) };
}
