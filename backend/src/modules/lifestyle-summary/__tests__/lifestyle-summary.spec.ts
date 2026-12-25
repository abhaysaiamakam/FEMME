import { describe, expect, it } from 'vitest';

import { addDays, dayInZone, entryDay } from '../day-reading.js';
import { LifestyleSummaryService } from '../lifestyle-summary.service.js';

const NOW = new Date('2026-06-15T10:00:00.000Z');

/** A log that pages like the real ones: newest first, a hundred to a page, a cursor while more remain. */
function log(rows: Array<Record<string, unknown>>) {
  let pages = 0;
  return {
    pages: () => pages,
    list: async (_actor: string, _owner: string, query: { limit?: number; cursor?: string }) => {
      pages += 1;
      const size = query.limit ?? 50;
      const from = query.cursor ? Number(query.cursor) : 0;
      return { data: rows.slice(from, from + size), nextCursor: from + size < rows.length ? String(from + size) : null };
    },
  };
}
const make = (activity: ReturnType<typeof log>, zone = 'UTC') =>
  new LifestyleSummaryService({ read: async () => ({ timeZone: zone }) } as never, activity as never, log([]) as never, log([]) as never, log([]) as never, log([]) as never);
const entry = (day: string, minutes?: number) => ({ startedOn: { value: day, precision: 'DAY' }, ...(minutes ? { durationMinutes: minutes } : {}) });

describe('reading a day from a log entry', () => {
  it('reads an instant in her own zone and keeps a date as she gave it', () => {
    expect(entryDay({ startedAt: '2026-06-14T20:00:00.000Z' }, 'started', 'Asia/Kolkata')).toBe('2026-06-15');
    expect(entryDay({ startedAt: '2026-06-14T20:00:00.000Z' }, 'started', 'UTC')).toBe('2026-06-14');
    expect(entryDay({ occurredOn: '2026-06-01' }, 'occurred', 'UTC')).toBe('2026-06-01');
    expect(entryDay({ occurredOn: { value: '2026-06-02', precision: 'DAY' } }, 'occurred', 'UTC')).toBe('2026-06-02');
  });
  it('gives no day, and guesses none, for an unknown date', () => {
    expect(entryDay({ startedOn: { value: null, precision: 'UNKNOWN' } }, 'started', 'UTC')).toBeNull();
    expect(entryDay({}, 'started', 'UTC')).toBeNull();
    expect(entryDay({ startedAt: 'not a date', startedOn: 'nonsense' }, 'started', 'UTC')).toBeNull();
  });
  it('knows an unknown zone as UTC and adds days across a month end', () => {
    expect(dayInZone(NOW, 'Not/AZone')).toBe('2026-06-15');
    expect(addDays('2026-06-30', 1)).toBe('2026-07-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('activity consistency (H4 stage C)', () => {
  it('counts days, not entries, and splits the period into weeks that cover it exactly once', async () => {
    const body = await make(log([entry('2026-06-15', 10), entry('2026-06-15', 20), entry('2026-06-09'), entry('2026-05-20')])).activityConsistency('u', 30, NOW);
    expect(body).toMatchObject({ activeDays: 3, entries: 4, minutesRecorded: 30, entriesWithoutMinutes: 2 });
    expect(body.weeks[0]!.from).toBe('2026-05-17');
    expect(body.weeks.at(-1)!.to).toBe('2026-06-15');
    expect(body.weeks.reduce((sum, week) => sum + week.entries, 0)).toBe(body.entries);
  });

  it('stops paging once the entries are older than the period before it', async () => {
    const rows = [...Array(250).keys()].map((n) => entry(addDays('2026-06-15', -Math.floor(n / 2))));
    const source = log(rows);
    const body = await make(source).activityConsistency('u', 7, NOW);
    expect(body.incomplete).toBe(false);
    expect(source.pages()).toBeLessThan(3); // 250 entries span 125 days; only 14 days are needed
    expect(body.activeDays).toBe(7);
  });

  it('says it is incomplete, and does not pretend, when the log is longer than it will page through', async () => {
    const rows = Array.from({ length: 2500 }, () => entry('2026-06-15'));
    const source = log(rows);
    const body = await make(source).activityConsistency('u', 30, NOW);
    expect(source.pages()).toBe(20);
    expect(body.incomplete).toBe(true);
    expect(body.entries).toBe(2000);
  });

  it('puts an entry on her day in her zone, so one made just after midnight there is not counted yesterday', async () => {
    const body = await make(log([{ startedAt: '2026-06-14T20:30:00.000Z', durationMinutes: 15 }]), 'Asia/Kolkata').activityConsistency('u', 7, NOW);
    expect(body.weeks.at(-1)).toMatchObject({ to: '2026-06-15' });
    expect(body.activeDays).toBe(1);
    expect(body.period.to).toBe('2026-06-15');
  });

  it('counts an undated entry as undated and places it nowhere', async () => {
    const body = await make(log([{ startedOn: { value: null, precision: 'UNKNOWN' } }, entry('2026-06-15')])).activityConsistency('u', 7, NOW);
    expect(body).toMatchObject({ activeDays: 1, entries: 1, undatedEntries: 1 });
  });
});
