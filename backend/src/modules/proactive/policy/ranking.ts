import type { Candidate } from '../candidate.js';
import { KINDS, type KindKey } from '../proactive-kinds.js';
import type { PolicyConfig } from './config.js';

/** What she has done lately, as counts: all that the cost of a new item may read (never a health value). */
export interface RankContext {
  /** Items created for her in the last 7 days. */
  recentItems: number;
  /** Per kind: dismissals in a row, and how often she opened what she was shown. */
  kinds: ReadonlyMap<KindKey, { dismissStreak: number; shown: number; opened: number; daysSinceOpen: number | null }>;
}

export interface Ranked {
  candidate: Candidate;
  score: number;
  benefit: number;
  cost: number;
  /** Why it scored as it did, as codes (D20). */
  reasons: string[];
}

const clamp = (value: number, low = 0, high = 100): number => Math.min(high, Math.max(low, value));

/**
 * The explainable ranking (M14.4 D20, PRO-053): bounded whole numbers, no model. Benefit is how well the support stands, how new it is, how
 * useful right now and how recent; cost is the load on her lately and what she did with this kind before. The reasons are returned as codes
 * so the decision can be shown and stored without a value.
 */
export function rank(candidate: Candidate, context: RankContext, cfg: PolicyConfig): Ranked {
  const w = cfg.rank.weights;
  const recency = clamp(100 - Math.floor(candidate.signals.ageDays) * cfg.rank.recencyPerDay);
  const benefit = Math.round((w.strength * candidate.signals.strength + w.novelty * candidate.signals.novelty + w.actionability * candidate.signals.actionability + w.recency * recency) / 100);
  const reasons: string[] = [];
  if (candidate.signals.strength >= 70) reasons.push('STRONG_SUPPORT');
  if (candidate.signals.novelty >= 70) reasons.push('NEW_SINCE_LAST');
  if (candidate.signals.actionability >= 70) reasons.push('ACTIONABLE');
  if (recency >= 70) reasons.push('RECENT');

  const c = cfg.rank.cost;
  const load = Math.min(c.maxLoad, context.recentItems * c.perRecentItem);
  const stat = context.kinds.get(candidate.kind);
  let fatigue = 0;
  if (stat) {
    fatigue = Math.min(c.maxFatigue, stat.dismissStreak * c.perDismissInRow);
    if (stat.shown >= 5 && stat.opened / stat.shown < 0.2) fatigue += c.lowOpenRate;
    if (stat.shown >= 3 && (stat.daysSinceOpen === null || stat.daysSinceOpen > 14)) fatigue += c.noRecentOpen;
    if (stat.dismissStreak > 0) reasons.push('KIND_DISMISSED_LATELY');
    if (stat.shown >= 5 && stat.opened / stat.shown < 0.2) reasons.push('LOW_OPEN_RATE');
  }
  if (load > 0) reasons.push('RECENT_LOAD');
  const cost = load + fatigue;
  return { candidate, benefit, cost, score: clamp(benefit - cost), reasons };
}

/** Highest score first; equal scores by the kind's priority, then by the dedupe key, so the order never depends on input order. */
export function byRank(a: Ranked, b: Ranked): number {
  return b.score - a.score || KINDS[a.candidate.kind].priority - KINDS[b.candidate.kind].priority || a.candidate.dedupeKey.localeCompare(b.candidate.dedupeKey);
}

export const isMeaningful = (ranked: Ranked, cfg: PolicyConfig): boolean => ranked.score >= cfg.rank.minScore;
