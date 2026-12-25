import { refKey, type SupportRef } from '../candidate.js';
import type { SupportClass } from '../proactive-kinds.js';

/** What is true now about something an item rests on. */
export interface RefState {
  status: 'CURRENT' | 'STALE' | 'SUPERSEDED' | 'DELETED' | 'EDITED';
  /** For a finding: whether it holds a result or only says there was not enough data. */
  outcome?: 'RESULT' | 'INSUFFICIENT_DATA';
  /** For a record: its revision now. */
  revision?: number;
}

export type SupportVerdict = { valid: true } | { valid: false; reason: SupportFailure };
export type SupportFailure = 'NO_SUPPORT' | 'SUPPORT_UNKNOWN' | 'FINDING_STALE' | 'FINDING_SUPERSEDED' | 'FINDING_NO_RESULT' | 'RECORD_DELETED' | 'RECORD_CHANGED';

/**
 * The support rule (M14.4 D4, PRO-043, PRO-046, PRO-058): an item stands only while **every** reference it rests on still holds. It is
 * asked when a candidate is made, when the item is sent and when she opens it. A finding must be current and hold a result; a record must
 * still exist and be at the revision the item was made from. Anything unknown counts as unsupported, never as fine.
 */
export function checkSupport(support: readonly SupportRef[], supportClass: SupportClass, states: ReadonlyMap<string, RefState>): SupportVerdict {
  if (support.length === 0) return { valid: false, reason: 'NO_SUPPORT' };
  if (supportClass === 'FINDING_RESULT' && !support.some((ref) => ref.type === 'FINDING')) return { valid: false, reason: 'NO_SUPPORT' };
  for (const ref of support) {
    const state = states.get(refKey(ref));
    if (!state) return { valid: false, reason: 'SUPPORT_UNKNOWN' };
    if (ref.type === 'FINDING') {
      if (state.status === 'SUPERSEDED') return { valid: false, reason: 'FINDING_SUPERSEDED' };
      if (state.status === 'STALE') return { valid: false, reason: 'FINDING_STALE' };
      if (state.status === 'DELETED') return { valid: false, reason: 'RECORD_DELETED' };
      if (state.outcome !== 'RESULT') return { valid: false, reason: 'FINDING_NO_RESULT' };
      continue;
    }
    if (state.status === 'DELETED') return { valid: false, reason: 'RECORD_DELETED' };
    if (state.status === 'EDITED') return { valid: false, reason: 'RECORD_CHANGED' };
    if (ref.revision !== undefined && state.revision !== undefined && state.revision !== ref.revision) return { valid: false, reason: 'RECORD_CHANGED' };
    if (state.status !== 'CURRENT') return { valid: false, reason: 'SUPPORT_UNKNOWN' };
  }
  return { valid: true };
}
