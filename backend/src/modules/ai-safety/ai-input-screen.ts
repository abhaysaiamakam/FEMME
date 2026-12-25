import { normaliseText, isTextRule, parseSafetyTextRule, TEXT_LEVELS, type TextLevel } from './safety-text-rule.js';

/**
 * Screens what a woman writes to FEMME AI against the approved text rules (M13.3 stage A, plan D2 to D5). Pure and deterministic.
 * **There is no "safe" state**: a question that matches nothing is NOT_ASSESSED, because a word list cannot know what a person means
 * (it ignores negation on purpose: "no chest pain" still raises the guidance, the safe direction). A match is reported even when
 * another rule could not be read.
 */
export type ScreenState = 'MATCHED' | 'NOT_ASSESSED';
export type ScreenReason = 'NO_APPROVED_TEXT_RULES' | 'LANGUAGE_NOT_COVERED' | 'NO_PHRASE_MATCHED' | 'RULE_UNREADABLE' | 'CHECK_FAILED';

export interface ScreenMatch {
  /** The language the rule is written in (its guidance is looked for in hers first, then in this one). */
  language?: string;
  ruleKey: string;
  version: number;
  level: TextLevel;
  guidanceContentKey: string;
}

export interface ScreenAssessment {
  state: ScreenState;
  /** The most urgent level matched. */
  level: TextLevel | null;
  matches: ScreenMatch[];
  /** Why the question was not, or not wholly, assessed. Never empty unless a rule matched and every rule could be read. */
  reasons: ScreenReason[];
}

export interface TextRuleInput {
  key: string;
  version: number;
  parameters: unknown;
}

export const NOT_CHECKED: ScreenAssessment = { state: 'NOT_ASSESSED', level: null, matches: [], reasons: ['CHECK_FAILED'] };

export function screenText(question: string, rules: readonly TextRuleInput[], language: string): ScreenAssessment {
  const text = ` ${normaliseText(question)} `;
  const reasons = new Set<ScreenReason>();
  const found: ScreenMatch[] = [];
  let readable = 0;
  let inLanguage = 0;
  for (const input of rules) {
    if (!isTextRule(input.parameters)) continue;
    let rule;
    try {
      rule = parseSafetyTextRule(input.parameters);
    } catch {
      reasons.add('RULE_UNREADABLE');
      continue;
    }
    readable += 1;
    // every approved rule is tried, whatever language it is written in (F1): a phrase list never makes a message less safe by trying more phrases, and what language she writes in is not for a request to say
    if (rule.language === language) inLanguage += 1;
    if (rule.phraseGroups.every((group) => group.some((phrase) => text.includes(` ${phrase} `)))) {
      found.push({ language: rule.language, ruleKey: input.key, version: input.version, level: rule.level, guidanceContentKey: rule.guidanceContentKey });
    }
  }
  if (readable === 0 && !reasons.has('RULE_UNREADABLE')) reasons.add('NO_APPROVED_TEXT_RULES');
  else if (readable > 0 && inLanguage === 0) reasons.add('LANGUAGE_NOT_COVERED');
  found.sort((a, b) => TEXT_LEVELS.indexOf(a.level) - TEXT_LEVELS.indexOf(b.level) || a.ruleKey.localeCompare(b.ruleKey) || a.version - b.version);
  if (found.length) return { state: 'MATCHED', level: found[0].level, matches: found, reasons: [...reasons].sort() };
  if (readable > 0) reasons.add('NO_PHRASE_MATCHED');
  return { state: 'NOT_ASSESSED', level: null, matches: [], reasons: [...reasons].sort() };
}
