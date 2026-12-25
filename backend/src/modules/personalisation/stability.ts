import type { Suggestion } from './inference.js';

/**
 * Stable, predictable adaptation (M14.2 D3; PAH-031). **Draft defaults for DD-032**: recorded as draft, not clinical, and they say
 * nothing about her health. A minor variation in use never changes her experience, and the engine changes at most one thing per period.
 */
export const STABILITY = {
  /** Distinct days of use, in the last 30, needed before the engine may apply a change by itself. */
  minDays: 14,
  /** A new choice must beat what she has now by this much of the counted use. */
  margin: 0.15,
  /** At most one automatic change in this many days, across all kinds. */
  periodDays: 14,
  /** After she undid, rejected or cleared a key, the engine leaves it alone for this many days. */
  quietDays: 30,
} as const;

export type Decision = 'APPLY' | 'TOO_LITTLE_EVIDENCE' | 'NO_MARGIN' | 'PERIOD_LIMIT' | 'QUIET_PERIOD';

export interface DecideInput {
  candidate: Suggestion;
  /** The share of the counted use that her current (inferred) value accounts for, or null when nothing inferred is in force. */
  currentShare: number | null;
  now: Date;
  lastAutoChangeAt: Date | null;
  /** When she last undid, rejected or cleared this key. */
  lastHerNoAt: Date | null;
}

const DAY = 86_400_000;

export function decide({ candidate, currentShare, now, lastAutoChangeAt, lastHerNoAt }: DecideInput): Decision {
  if (lastHerNoAt && now.getTime() - lastHerNoAt.getTime() < STABILITY.quietDays * DAY) return 'QUIET_PERIOD';
  if (lastAutoChangeAt && now.getTime() - lastAutoChangeAt.getTime() < STABILITY.periodDays * DAY) return 'PERIOD_LIMIT';
  if (candidate.evidenceDays < STABILITY.minDays) return 'TOO_LITTLE_EVIDENCE';
  if (currentShare !== null && candidate.evidenceShare - currentShare < STABILITY.margin) return 'NO_MARGIN';
  return 'APPLY';
}

/** A band for how much a suggestion rests on, never a percentage claim about her. */
export function confidenceBand(days: number | null, share: number | null): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (days === null || days < STABILITY.minDays) return 'LOW';
  return days >= 21 && (share ?? 0) >= 0.8 ? 'HIGH' : 'MEDIUM';
}
