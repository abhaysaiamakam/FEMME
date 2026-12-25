/**
 * Works out, from the contractions she timed, how long each lasted and how far apart they came, and whether the pattern reaches the limits of
 * an approved rule. Pure: no clock, no database. **The numbers are never written here**: they come from the approved rule (parameters
 * `intervalMinutesAtMost`, `durationSecondsAtLeast`, `sustainedMinutes`), and with no approved rule nothing is said about the pattern.
 */
export interface TimedContraction { startedAt: Date; endedAt: Date | null }

export interface ContractionThreshold { intervalMinutesAtMost: number; durationSecondsAtLeast: number; sustainedMinutes: number }

export interface ContractionRow { startedAt: string; endedAt: string | null; durationSeconds: number | null; secondsSincePreviousStart: number | null }

export interface ContractionSummary {
  rows: ContractionRow[];
  count: number;
  /** Whole seconds; null when fewer than two were timed. */
  averageIntervalSeconds: number | null;
  averageDurationSeconds: number | null;
  /** True only when an approved rule exists and the most recent run of contractions meets all three of its limits. */
  reachesThreshold: boolean | null;
}

const seconds = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / 1000);

/** Reads the three numbers of an approved rule; anything else is not usable and the pattern stays unsaid. */
export function parseContractionThreshold(parameters: unknown): ContractionThreshold | null {
  if (typeof parameters !== 'object' || parameters === null || Array.isArray(parameters)) return null;
  const value = parameters as Record<string, unknown>;
  const keys = Object.keys(value).sort();
  if (keys.join() !== ['durationSecondsAtLeast', 'intervalMinutesAtMost', 'sustainedMinutes'].join()) return null;
  const numbers = [value.intervalMinutesAtMost, value.durationSecondsAtLeast, value.sustainedMinutes];
  if (!numbers.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return null;
  return { intervalMinutesAtMost: value.intervalMinutesAtMost as number, durationSecondsAtLeast: value.durationSecondsAtLeast as number, sustainedMinutes: value.sustainedMinutes as number };
}

export function summariseContractions(contractions: readonly TimedContraction[], threshold: ContractionThreshold | null): ContractionSummary {
  const ordered = [...contractions].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const rows: ContractionRow[] = ordered.map((item, index) => ({
    startedAt: item.startedAt.toISOString(),
    endedAt: item.endedAt?.toISOString() ?? null,
    durationSeconds: item.endedAt ? seconds(item.startedAt, item.endedAt) : null,
    secondsSincePreviousStart: index === 0 ? null : seconds(ordered[index - 1].startedAt, item.startedAt),
  }));
  const intervals = rows.flatMap((row) => (row.secondsSincePreviousStart === null ? [] : [row.secondsSincePreviousStart]));
  const durations = rows.flatMap((row) => (row.durationSeconds === null ? [] : [row.durationSeconds]));
  const mean = (values: number[]) => (values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) / values.length));

  let reaches: boolean | null = null;
  if (threshold) {
    // the most recent run in which every contraction is long enough and each follows the last within the limit, and which lasts long enough
    let runStart = rows.length;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const long = rows[i].durationSeconds !== null && rows[i].durationSeconds! >= threshold.durationSecondsAtLeast;
      const close = i === rows.length - 1 || (rows[i + 1].secondsSincePreviousStart ?? Infinity) <= threshold.intervalMinutesAtMost * 60;
      if (!long || !close) break;
      runStart = i;
    }
    reaches = rows.length > 0 && runStart < rows.length && runStart < rows.length - 1
      ? new Date(rows[rows.length - 1].startedAt).getTime() - new Date(rows[runStart].startedAt).getTime() >= threshold.sustainedMinutes * 60_000
      : false;
  }
  return { rows, count: rows.length, averageIntervalSeconds: mean(intervals), averageDurationSeconds: mean(durations), reachesThreshold: reaches };
}
