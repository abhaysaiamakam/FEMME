import { PREFERENCES, type EngagementKindName } from '../experience/preference-registry.js';

/**
 * Suggestions from daily use counts (M14.1, plan D4). Deterministic and small on purpose. **Draft defaults for DD-032**: they are
 * recorded as draft, not clinical, and carry no meaning about her health. A suggestion is only ever shown to her; M14.1 never applies one.
 */
export const INFERENCE = {
  /** Distinct days of use needed before anything is suggested. */
  minDays: 7,
  /** For a single choice: the share of all counted uses the top one needs. */
  minShare: 0.6,
  /** Only the last this many days are read. */
  windowDays: 30,
  /** A suggestion she rejected is not offered again for this long. */
  reofferAfterDays: 30,
  /** Counts older than this are deleted. */
  keepDays: 90,
} as const;

export interface DayCount {
  day: string;
  kind: EngagementKindName;
  key: string;
  count: number;
}

export interface Suggestion {
  key: string;
  value: string | string[];
  evidenceDays: number;
  evidenceShare: number;
}

interface Ranked {
  key: string;
  days: number;
  uses: number;
}

/** The votes behind one preference: per counted key (or per voted value), distinct days and uses. */
function tally(definition: (typeof PREFERENCES)[string], counts: readonly DayCount[]) {
  const rows = counts.filter((row) => row.kind === definition.inferFrom && row.count > 0);
  const perKey = new Map<string, { days: Set<string>; uses: number }>();
  const allDays = new Set<string>();
  let total = 0;
  for (const row of rows) {
    const key = definition.votes ? definition.votes[row.key] : row.key;
    if (key === undefined) continue;
    const entry = perKey.get(key) ?? { days: new Set<string>(), uses: 0 };
    entry.days.add(row.day);
    entry.uses += row.count;
    perKey.set(key, entry);
    allDays.add(row.day);
    total += row.count;
  }
  const ranked: Ranked[] = [...perKey.entries()].map(([key, entry]) => ({ key, days: entry.days.size, uses: entry.uses }));
  return { total, allDays: allDays.size, ranked };
}

/** What the counts support. Ties never make a suggestion for a single choice. */
export function infer(counts: readonly DayCount[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (const definition of Object.values(PREFERENCES)) {
    if (!definition.inferFrom) continue;
    const { total, allDays, ranked } = tally(definition, counts);
    if (total === 0) continue;
    if (definition.kind === 'ENUM') {
      const top = [...ranked].sort((a, b) => b.uses - a.uses || a.key.localeCompare(b.key));
      const first = top[0];
      if (allDays < INFERENCE.minDays || first.days < INFERENCE.minDays) continue;
      if (top[1] && top[1].uses === first.uses) continue;
      const share = first.uses / total;
      if (share < INFERENCE.minShare) continue;
      out.push({ key: definition.key, value: first.key, evidenceDays: first.days, evidenceShare: round(share) });
    } else {
      const chosen = [...ranked].sort((a, b) => b.days - a.days || b.uses - a.uses || a.key.localeCompare(b.key)).filter((entry) => entry.days >= INFERENCE.minDays).slice(0, definition.listSize ?? 3);
      if (chosen.length === 0) continue;
      out.push({
        key: definition.key,
        value: chosen.map((entry) => entry.key),
        evidenceDays: Math.min(...chosen.map((entry) => entry.days)),
        evidenceShare: round(chosen.reduce((sum, entry) => sum + entry.uses, 0) / total),
      });
    }
  }
  return out;
}

/** The share of the counted use that a value (or every item of a list) accounts for: what the current choice is worth, for the stability margin. */
export function shareOf(counts: readonly DayCount[], key: string, value: unknown): number {
  const definition = PREFERENCES[key];
  if (!definition?.inferFrom) return 0;
  const { total, ranked } = tally(definition, counts);
  if (total === 0) return 0;
  const wanted = new Set(Array.isArray(value) ? (value as string[]) : [String(value)]);
  return round(ranked.filter((entry) => wanted.has(entry.key)).reduce((sum, entry) => sum + entry.uses, 0) / total);
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Her calendar day for `now` in her own zone, as YYYY-MM-DD. An unknown zone falls back to UTC. */
export function dayInZone(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
