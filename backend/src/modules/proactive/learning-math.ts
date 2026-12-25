import { STABILITY } from '../personalisation/stability.js';
import type { KindStatLike } from './policy/kind-stats.js';
import { WINDOWS } from './settings.js';

/**
 * What the engine may learn from how she uses what it points out (M14.4 D28; PRO-060), as a pure function. It reuses the M14.2 stability
 * rule (days of evidence, a margin, one change in a period, quiet days after her no) and **can only do one thing: move her window toward
 * the hours in which she actually opens items**. It can never raise a cap, turn a kind on, add a notification or change a choice she made
 * herself. Opening items is read as a habit of using the app, never as anything about her health.
 *
 * Lowering how often something is said is already covered, and in the safe direction: the default digest is the lowest cadence, a choice she
 * made is hers, and three dismissals in a row pause a kind (`kind-stats.ts`). So there is nothing here that could raise a cadence.
 */
export const LEARNING = {
  /** Opens (across kinds) needed before a window is compared. */
  minOpens: 8,
} as const;

export type WindowName = keyof typeof WINDOWS;
export const WINDOW_NAMES = Object.keys(WINDOWS) as WindowName[];

export type LearningReason = 'NOT_AUTO' | 'EXPLICIT_CHOICE' | 'TOO_LITTLE_EVIDENCE' | 'NO_MARGIN' | 'PERIOD_LIMIT' | 'QUIET_PERIOD' | 'NOTHING_TO_LEARN';
export type LearningDecision = { change: { key: 'proactive.window'; value: WindowName; evidenceDays: number; evidenceShare: number } } | { change: null; reason: LearningReason };

export interface LearningInput {
  /** Her counts per kind (only `openHours` and the first count date are read). */
  stats: ReadonlyArray<Pick<KindStatLike, 'openHours'> & { createdAt: Date }>;
  currentWindow: WindowName;
  /** She chose the window herself: the engine leaves it alone. */
  windowIsExplicit: boolean;
  /** `adaptation.mode` is AUTO, she consented and has not paused collection. */
  autoAllowed: boolean;
  now: Date;
  lastAutoChangeAt: Date | null;
  /** When she last undid, rejected or cleared this key, or called its change not helpful. */
  lastHerNoAt: Date | null;
}

const DAY = 86_400_000;

/** The share of her opens (by local hour) that fall in each window; hours outside every window count in none. */
export function shareByWindow(stats: LearningInput['stats']): { shares: Record<WindowName, number>; opens: number } {
  const hours = Array.from({ length: 24 }, (_, hour) => stats.reduce((sum, stat) => sum + (stat.openHours[hour] ?? 0), 0));
  const opens = hours.reduce((a, b) => a + b, 0);
  const shares = Object.fromEntries(WINDOW_NAMES.map((name) => {
    const { startHour, endHour } = WINDOWS[name]!;
    const inside = hours.slice(startHour, endHour).reduce((a, b) => a + b, 0);
    return [name, opens === 0 ? 0 : inside / opens];
  })) as Record<WindowName, number>;
  return { shares, opens };
}

export function learn(input: LearningInput): LearningDecision {
  if (!input.autoAllowed) return { change: null, reason: 'NOT_AUTO' };
  if (input.windowIsExplicit) return { change: null, reason: 'EXPLICIT_CHOICE' };
  const { now } = input;
  if (input.lastHerNoAt && now.getTime() - input.lastHerNoAt.getTime() < STABILITY.quietDays * DAY) return { change: null, reason: 'QUIET_PERIOD' };
  if (input.lastAutoChangeAt && now.getTime() - input.lastAutoChangeAt.getTime() < STABILITY.periodDays * DAY) return { change: null, reason: 'PERIOD_LIMIT' };
  const first = input.stats.reduce<Date | null>((earliest, stat) => (earliest === null || stat.createdAt < earliest ? stat.createdAt : earliest), null);
  const evidenceDays = first === null ? 0 : Math.max(0, Math.floor((now.getTime() - first.getTime()) / DAY));
  const { shares, opens } = shareByWindow(input.stats);
  if (evidenceDays < STABILITY.minDays || opens < LEARNING.minOpens) return { change: null, reason: 'TOO_LITTLE_EVIDENCE' };
  // the best window; a tie is no reason to move anything
  const ranked = [...WINDOW_NAMES].sort((a, b) => shares[b] - shares[a] || a.localeCompare(b));
  const best = ranked[0]!;
  if (shares[best] === (shares[ranked[1]!] ?? 0)) return { change: null, reason: 'NO_MARGIN' };
  if (best === input.currentWindow) return { change: null, reason: 'NOTHING_TO_LEARN' };
  if (shares[best] - shares[input.currentWindow] < STABILITY.margin) return { change: null, reason: 'NO_MARGIN' };
  return { change: { key: 'proactive.window', value: best, evidenceDays, evidenceShare: Math.round(shares[best] * 100) / 100 } };
}
