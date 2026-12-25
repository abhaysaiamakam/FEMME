/**
 * A check on the words of content before it is published (M3.4 D9, SAF-012): no reassurance that something is harmless,
 * and no statement that one thing caused what she has. English only. It catches some plain phrasings, not their meaning:
 * it is a guard beside clinical review, never a substitute for it.
 */
const RULES: ReadonlyArray<readonly ['FALSE_REASSURANCE' | 'CAUSE_ABOUT_HER', RegExp]> = [
  ['FALSE_REASSURANCE', /\bnothing to (?:worry|be concerned) about\b/],
  ['FALSE_REASSURANCE', /\bno need to (?:see|contact|call|visit) (?:a |an |your )?(?:doctor|clinician|midwife|hospital)\b/],
  ['FALSE_REASSURANCE', /\b(?:it|this|that) is (?:completely |totally |perfectly )?(?:harmless|nothing serious)\b/],
  ['FALSE_REASSURANCE', /\byou are (?:completely |totally |perfectly )?safe\b/],
  ['FALSE_REASSURANCE', /\b(?:do not|don't) worry\b/],
  ['CAUSE_ABOUT_HER', /\byour [a-z' -]{1,40}? (?:is|are|was|were) caused by\b/],
  ['CAUSE_ABOUT_HER', /\b(?:is|are|was|were) causing your\b/],
  ['CAUSE_ABOUT_HER', /\bcaused your\b/],
];

export type WordingProblem = (typeof RULES)[number][0];

/** The kinds of problem found, without the words themselves. */
export function wordingProblems(...texts: readonly string[]): WordingProblem[] {
  const plain = texts.join('\n').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
  return [...new Set(RULES.filter(([, pattern]) => pattern.test(plain)).map(([code]) => code))].sort();
}
