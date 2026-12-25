/**
 * The place where an urgent-symptom check on what she writes will go (M13.3). **Nothing is assessed yet**: the safety evaluator of M3.4
 * checks structured values only and reports free text as "not assessed" (D2), and a free-text check needs clinical review. This
 * placeholder therefore never says a question is safe or not urgent, which is a state that must not exist (M3.4 D4). It exists so the
 * orchestration has its second step and the answer can say plainly that the check is not available.
 */
export interface SafetyPrecheck {
  state: 'NOT_ASSESSED';
  reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE';
}

export function safetyPrecheck(_question: string): SafetyPrecheck {
  return { state: 'NOT_ASSESSED', reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE' };
}

/**
 * What the input screen of the safety layer (M13.3) found, as the context needs to know it: whether something matched, why nothing was
 * assessed, and how many rules matched. Never the question or a phrase. The orchestration does not import the safety layer.
 */
export interface ScreenSummary {
  state: 'MATCHED' | 'NOT_ASSESSED';
  reasons: readonly string[];
  matches: number;
}

/** What the answer says about the urgent-symptom check: it is never "safe", and says what happened (plan D4). */
export function screenLimit(screen: ScreenSummary | undefined): string {
  if (!screen) return 'The urgent-symptom check on what she writes is not available yet; nothing here says her question is safe or not urgent.';
  if (screen.state === 'MATCHED') return 'Something in the question matched an urgent-symptom or crisis rule, so reviewed guidance is shown first. FEMME AI does not assess how urgent anything is.';
  if (screen.reasons.includes('NO_PHRASE_MATCHED') && !screen.reasons.includes('CHECK_FAILED')) {
    return 'No urgent-symptom phrase was recognised in the question. That is not an assessment: FEMME AI cannot tell whether anything is urgent, and nothing here says her question is safe or not urgent.';
  }
  return 'The urgent-symptom check on what she writes could not be run (no approved rules for this language, or the check failed); nothing here says her question is safe or not urgent.';
}
