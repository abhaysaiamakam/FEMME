import type { Analysis } from './analysis-contract.js';
import type { CycleTally, Shortfall, WindowAnalysis } from './analysis-gates.js';

/**
 * What a window analysis still needs from her (M11.5, G8), worked out from the relationship's own numbers and the usual
 * length of her own cycles. It asks for entries on ordinary days; it never asks her to look for a symptom, and a day she
 * does not answer stays unknown.
 */
export type Needed =
  | { kind: 'LOG_AWAY_FROM_WINDOW'; daysPerCycle: number; fromCycleDay?: number; toCycleDay?: number }
  | { kind: 'MORE_CYCLES'; cycles: number };

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
};

/** The cycle days outside the window, as one run, where that can be said before the cycle has ended. */
function outsideRun(analysis: WindowAnalysis, typical: number): [number, number] | null {
  const window = analysis.window;
  const run: [number, number] | null = !('phase' in window) ? [window.daysAfter + 2, typical - window.daysBefore] : window.phase === 'LUTEAL' ? [1, typical - window.lutealDays] : null;
  return run && run[1] >= run[0] ? run : null;
}

export function neededFor(analysis: WindowAnalysis, shortfall: Shortfall, tallies: readonly CycleTally[], times: number): Needed | undefined {
  if (shortfall === 'TOO_FEW_CYCLES_PER_HALF') return { kind: 'MORE_CYCLES', cycles: 2 * analysis.halves.minCycles - times };
  if (tallies.length === 0) return undefined;
  const typical = median(tallies.map((tally) => tally.days));
  const daysIn = tallies.reduce((sum, tally) => sum + tally.daysIn, 0);
  const insideShare = daysIn ? tallies.reduce((sum, tally) => sum + tally.loggedIn, 0) / daysIn : 0;
  const share = Math.max(analysis.coverage.minOutsideShare, analysis.coverage.minOutsideToInside * insideShare);
  const run = outsideRun(analysis, typical);
  const outside = run ? run[1] - run[0] + 1 : typical - Math.round(daysIn / tallies.length);
  if (outside < 1) return undefined;
  // the small subtraction keeps a whole number from being rounded up by binary arithmetic
  const daysPerCycle = Math.min(outside, Math.ceil(share * outside - 1e-9));
  return { kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle, ...(run ? { fromCycleDay: run[0], toCycleDay: run[1] } : {}) };
}

/** A count asked out of more times than she has yet had. */
export function moreCycles(analysis: Extract<Analysis, { type: 'recurrence' }>, times: number): Needed | undefined {
  return times < analysis.atLeast.of ? { kind: 'MORE_CYCLES', cycles: analysis.atLeast.of - times } : undefined;
}

/** The cycle days to remind her on: as many as are needed, spread evenly over the days that count. */
export function reminderDays(needed: readonly Needed[]): number[] {
  const days = new Set<number>();
  for (const item of needed) {
    if (item.kind !== 'LOG_AWAY_FROM_WINDOW' || item.fromCycleDay === undefined || item.toCycleDay === undefined) continue;
    const span = item.toCycleDay - item.fromCycleDay + 1;
    for (let index = 0; index < item.daysPerCycle; index += 1) days.add(item.fromCycleDay + Math.floor(((index + 0.5) * span) / item.daysPerCycle));
  }
  return [...days].sort((a, b) => a - b);
}
