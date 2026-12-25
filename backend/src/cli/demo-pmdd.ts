import { addDays } from './demo-data/life-generator.js';

/**
 * Made-up daily PMDD answers for a demonstration woman, laid on her own recorded periods. The harder days are planted more often in the week before
 * a period, unevenly, with ordinary days in between and days without an entry, so that the picture looks like a real diary and not a drawing.
 */
export type Level = 'NONE' | 'A_LITTLE' | 'QUITE_A_LOT' | 'SEVERE';
export interface PmddEntry { day: string; irritability: Level; anxiety: Level; lowMood?: Level; dayAffected?: Level; lifeAffected?: Level }
const NAMES: readonly Level[] = ['NONE', 'A_LITTLE', 'QUITE_A_LOT', 'SEVERE'];
/** How hard each of the last days before a period was, the last day last: one line for each of her latest cycles, the oldest first. */
const HARD: ReadonlyArray<readonly number[]> = [[1, 1, 2, 2, 1, 3, 2], [0, 1, 1, 2, 3, 3, 2], [0, 0, 1, 0, 1, 2, 1], [1, 2, 2, 3, 2, 3, 3], [0, 1, 2, 2, 2, 3, 2]];

export function pmddDiary(starts: readonly string[], lastDay: string): PmddEntry[] {
  const last = [...starts].sort().slice(-(HARD.length)), out: PmddEntry[] = [], put = (n: number) => NAMES[Math.max(0, Math.min(3, n))]!;
  for (const [i, start] of last.entries()) {
    const next = last[i + 1] ?? null;
    for (let day = start, n = 0; day <= lastDay && (!next || day < next); day = addDays(day, 1), n += 1) {
      const turn = (n * 7 + i * 5) % 11, left = next ? Math.round((Date.parse(next) - Date.parse(day)) / 86_400_000) : 29 - n; // the present cycle is taken as about four weeks, only to choose made-up answers
      if (left > 7 ? turn % 3 === 1 : turn === 1) continue; // a day she did not write
      const base = left <= 7 ? HARD[HARD.length - last.length + i]![Math.min(6, 7 - left)]! : n < 2 ? 1 : turn === 4 ? 1 : turn === 9 && i % 2 ? 2 : 0;
      out.push({ day, irritability: put(base), anxiety: put(base - (turn % 2)), ...(turn === 6 ? {} : { lowMood: put(base - (turn % 3 === 0 ? 1 : 0)), dayAffected: put(base - 1) }), ...(turn % 4 === 3 ? {} : { lifeAffected: put(base - 1 - (turn % 2)) }) });
    }
  }
  return out;
}
