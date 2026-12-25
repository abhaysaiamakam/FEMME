import type { Candidate } from '../candidate.js';
import { refKey } from '../candidate.js';

/**
 * Safety is not engagement (M14.4 D31, PRO-011, PRO-063). A candidate resting on anything a safety rule matched is **dropped**: the safety path
 * owns it, with its own reviewed wording and no caps. The engine never says it, never softens it and never competes with it.
 * `safetyRefs` holds the `type:id` keys of every record or finding a current safety notice names.
 */
export function touchesSafety(candidate: Pick<Candidate, 'support'>, safetyRefs: ReadonlySet<string>): boolean {
  return candidate.support.some((ref) => safetyRefs.has(refKey(ref)));
}
