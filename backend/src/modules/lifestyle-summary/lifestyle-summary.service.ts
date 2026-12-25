import { Injectable } from '@nestjs/common';

import { ExperienceContextService } from '../experience/experience-context.service.js';
import { ActivityEntriesService } from '../wellbeing/activity-entries.service.js';
import { CheckInsService } from '../wellbeing/check-ins.service.js';
import { FoodEntriesService } from '../wellbeing/food-entries.service.js';
import { HydrationEntriesService } from '../wellbeing/hydration-entries.service.js';
import { SleepEntriesService } from '../wellbeing/sleep-entries.service.js';
import { addDays, dayInZone, entryDay } from './day-reading.js';

export const PERIODS = [7, 14, 30, 60, 90] as const;
export const DEFAULT_PERIOD = 30;
const PAGE = 100;
const MAX_PAGES = 20;

type Row = Record<string, unknown>;
type Lister = { list(actorId: string, ownerId: string, query: { limit?: number; cursor?: string }): Promise<{ data: unknown[]; nextCursor: string | null }> };
interface Dated { day: string | null; row: Row }
/** A record a count rests on, so that a statement made from it can be traced (at most {@link MAX_REFS} per log). */
export interface CountedRef { id: string; revision: number | null }
const MAX_REFS = 60;
const refsOf = (rows: Dated[]): CountedRef[] =>
  rows
    .filter((entry): entry is Dated & { row: Row & { id: string } } => typeof entry.row.id === 'string')
    .sort((a, b) => (b.day ?? '').localeCompare(a.day ?? '') || b.row.id.localeCompare(a.row.id))
    .slice(0, MAX_REFS)
    .map((entry) => ({ id: entry.row.id, revision: typeof entry.row.revision === 'number' ? entry.row.revision : null }));

const LIMITS_NOTE = 'This counts only what you recorded. A day with nothing recorded is not a missed day: you may simply not have written it down. Nothing here is a target, a score or advice.';

/**
 * Descriptive summaries of her everyday records (H4 stage C, M17.3): how many days she was active, and how many days she recorded sleep, activity,
 * drinks, food and check-ins, set beside the period before. **Counts and her own durations only**: no target, no streak, no grade, no cause, and an
 * entry with no known date is counted as undated and never placed. Reads through the services that guard each log (never a table of its own),
 * for her own account only; nothing is stored.
 */
@Injectable()
export class LifestyleSummaryService {
  constructor(
    private readonly experience: ExperienceContextService,
    private readonly activity: ActivityEntriesService,
    private readonly sleep: SleepEntriesService,
    private readonly hydration: HydrationEntriesService,
    private readonly food: FoodEntriesService,
    private readonly checkIns: CheckInsService,
  ) {}

  /** Her entries of one log, newest first, from this day on; stops paging once the entries are older than that (bounded). */
  private async read(service: Lister, userId: string, prefix: 'started' | 'occurred', zone: string, since: string): Promise<{ entries: Dated[]; truncated: boolean }> {
    const entries: Dated[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await service.list(userId, userId, { limit: PAGE, cursor });
      let reachedOlder = false;
      for (const raw of result.data as Row[]) {
        const day = entryDay(raw, prefix, zone);
        if (day !== null && day < since) { reachedOlder = true; continue; }
        entries.push({ day, row: raw });
      }
      if (reachedOlder || !result.nextCursor) return { entries, truncated: false };
      cursor = result.nextCursor;
    }
    return { entries, truncated: true };
  }

  private window(days: number, zone: string, now: Date) {
    const to = dayInZone(now, zone);
    return { to, from: addDays(to, -(days - 1)), previousFrom: addDays(to, -(2 * days - 1)), previousTo: addDays(to, -days) };
  }

  /** How many entries of her sleep or activity log fall on a day of the last `days` days (undated entries are not counted). */
  async countDated(userId: string, log: 'sleep' | 'activity', days: number, now: Date = new Date()): Promise<number> {
    const zone = (await this.experience.read(userId)).timeZone;
    const win = this.window(days, zone, now);
    const { entries } = await this.read((log === 'sleep' ? this.sleep : this.activity) as unknown as Lister, userId, 'started', zone, win.from);
    return entries.filter((entry) => entry.day !== null && entry.day >= win.from && entry.day <= win.to).length;
  }

  /** How many days she recorded being active, week by week in her own words' units (minutes she gave), with no target. */
  async activityConsistency(userId: string, days: number = DEFAULT_PERIOD, now: Date = new Date()) {
    return (await this.activityConsistencyWithRefs(userId, days, now)).summary;
  }

  /** The same summary and the records it counts (this period first, then the one before), for FEMME AI to cite. */
  async activityConsistencyWithRefs(userId: string, days: number = DEFAULT_PERIOD, now: Date = new Date()) {
    const zone = (await this.experience.read(userId)).timeZone;
    const win = this.window(days, zone, now);
    const { entries, truncated } = await this.read(this.activity as unknown as Lister, userId, 'started', zone, win.previousFrom);
    const inWindow = entries.filter((entry) => entry.day !== null && entry.day >= win.from && entry.day <= win.to);
    const before = entries.filter((entry) => entry.day !== null && entry.day >= win.previousFrom && entry.day <= win.previousTo);
    const minutesOf = (rows: Dated[]) => rows.reduce((sum, entry) => sum + (typeof entry.row.durationMinutes === 'number' ? entry.row.durationMinutes : 0), 0);
    const distinct = (rows: Dated[]) => new Set(rows.map((entry) => entry.day)).size;
    const weeks: Array<{ from: string; to: string; activeDays: number; entries: number; minutes: number }> = [];
    for (let start = win.from; start <= win.to; start = addDays(start, 7)) {
      const end = addDays(start, 6) > win.to ? win.to : addDays(start, 6);
      const rows = inWindow.filter((entry) => entry.day! >= start && entry.day! <= end);
      weeks.push({ from: start, to: end, activeDays: distinct(rows), entries: rows.length, minutes: minutesOf(rows) });
    }
    const summary = {
      period: { from: win.from, to: win.to, days },
      activeDays: distinct(inWindow),
      entries: inWindow.length,
      minutesRecorded: minutesOf(inWindow),
      entriesWithoutMinutes: inWindow.filter((entry) => typeof entry.row.durationMinutes !== 'number').length,
      weeks,
      previous: { from: win.previousFrom, to: win.previousTo, activeDays: distinct(before), entries: before.length, minutesRecorded: minutesOf(before) },
      undatedEntries: entries.filter((entry) => entry.day === null).length,
      incomplete: truncated,
      note: LIMITS_NOTE,
    };
    return { summary, refs: refsOf([...inWindow, ...before]) };
  }

  /** The days she recorded each everyday log in this period and the one before; a sleep duration or drink count only as she wrote it. */
  async observations(userId: string, days: number = DEFAULT_PERIOD, now: Date = new Date()) {
    return (await this.observationsWithRefs(userId, days, now)).summary;
  }

  /** The same summary and, for each log, the records it counts (this period first, then the one before), for FEMME AI to cite. */
  async observationsWithRefs(userId: string, days: number = DEFAULT_PERIOD, now: Date = new Date()) {
    const zone = (await this.experience.read(userId)).timeZone;
    const win = this.window(days, zone, now);
    const sources: Array<[string, Lister, 'started' | 'occurred']> = [
      ['sleep', this.sleep as unknown as Lister, 'started'], ['activity', this.activity as unknown as Lister, 'started'], ['drinks', this.hydration as unknown as Lister, 'occurred'],
      ['food', this.food as unknown as Lister, 'occurred'], ['checkIns', this.checkIns as unknown as Lister, 'occurred'],
    ];
    const refs: Record<string, CountedRef[]> = {};
    const out: Record<string, { recordedDays: number; entries: number; previousRecordedDays: number; undatedEntries: number; incomplete: boolean; averageMinutes?: number | null }> = {};
    for (const [name, service, prefix] of sources) {
      const { entries, truncated } = await this.read(service, userId, prefix, zone, win.previousFrom);
      const now_ = entries.filter((entry) => entry.day !== null && entry.day >= win.from && entry.day <= win.to);
      const before = entries.filter((entry) => entry.day !== null && entry.day >= win.previousFrom && entry.day <= win.previousTo);
      out[name] = { recordedDays: new Set(now_.map((entry) => entry.day)).size, entries: now_.length, previousRecordedDays: new Set(before.map((entry) => entry.day)).size, undatedEntries: entries.filter((entry) => entry.day === null).length, incomplete: truncated };
      refs[name] = refsOf([...now_, ...before]);
      if (name === 'sleep') {
        const lengths = now_.map((entry) => entry.row.durationMinutes).filter((value): value is number => typeof value === 'number');
        out[name]!.averageMinutes = lengths.length === 0 ? null : Math.round(lengths.reduce((sum, value) => sum + value, 0) / lengths.length);
      }
    }
    return { summary: { period: { from: win.from, to: win.to, days }, previousPeriod: { from: win.previousFrom, to: win.previousTo }, logs: out, note: LIMITS_NOTE }, refs };
  }
}
