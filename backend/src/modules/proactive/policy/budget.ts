import type { Ranked } from './ranking.js';
import type { CapStatus } from './caps.js';
import type { PolicyConfig } from './config.js';

export interface Selection {
  chosen: Ranked[];
  /** Candidates that were fine but did not fit: why, as codes. */
  notChosen: Array<{ ranked: Ranked; reasons: string[] }>;
}

/**
 * The attention budget (M14.4 D20, D6): from the ranked candidates that passed every gate, take the best that fit what is left of her
 * caps, at most `perRun`, and never two about the same thread or of the same kind in one pass. The caps are a ceiling: with none left
 * nothing is chosen. `ranked` must already be sorted best first.
 */
export function selectWithinBudget(ranked: readonly Ranked[], caps: CapStatus, cfg: PolicyConfig): Selection {
  const chosen: Ranked[] = [];
  const notChosen: Selection['notChosen'] = [];
  const allowance = caps.open ? Math.min(cfg.caps.perRun, caps.remainingToday, caps.remainingThisWeek) : 0;
  const threads = new Set<string>();
  const kinds = new Set<string>();
  for (const item of ranked) {
    if (chosen.length >= allowance) {
      notChosen.push({ ranked: item, reasons: caps.open ? ['NOT_SELECTED'] : [...caps.reasons] });
      continue;
    }
    if (threads.has(item.candidate.threadKey) || kinds.has(item.candidate.kind)) {
      notChosen.push({ ranked: item, reasons: ['NOT_SELECTED'] });
      continue;
    }
    chosen.push(item);
    threads.add(item.candidate.threadKey);
    kinds.add(item.candidate.kind);
  }
  return { chosen, notChosen };
}
