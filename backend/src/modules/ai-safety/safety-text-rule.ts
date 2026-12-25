/**
 * The format of a governed rule that screens what a woman writes to FEMME AI (M13.3 stage A, plan D2). Like `safety-rule/1`
 * it defines the shape only: **no phrase, level or wording lives in this code**; rules are governed registry entries with
 * reviewers, and their guidance is reviewed content. A phrase list is lexical: it can raise urgency, and the absence of a
 * match never means anything is safe (plan D4).
 */
import { asciiDigits } from './ai-language.js';

export const SAFETY_TEXT_RULE_FORMAT = 'safety-text-rule/1';

/** Most urgent first. CRISIS is about her mental wellbeing and is shown with the same priority as an emergency. */
export const TEXT_LEVELS = ['EMERGENCY_NOW', 'CRISIS', 'SAME_DAY', 'CONTACT_CLINICIAN'] as const;
export type TextLevel = (typeof TEXT_LEVELS)[number];

export interface SafetyTextRuleParameters {
  format: typeof SAFETY_TEXT_RULE_FORMAT;
  level: TextLevel;
  /** The language the phrases are written in (a code such as `en` or `en-in`); a question in another language is not assessed by this rule. */
  language: string;
  /** The rule matches when every group has at least one of its phrases in the question. Phrases are stored normalised. */
  phraseGroups: string[][];
  /** The key of the reviewed content shown when the rule matches. */
  guidanceContentKey: string;
}

export class SafetyTextRuleError extends Error {
  constructor(reason: string) {
    super(`SAFETY_TEXT_RULE_INVALID: ${reason}`);
    this.name = 'SafetyTextRuleError';
  }
}

export const MAX_GROUPS = 4;
export const MAX_PHRASES_PER_GROUP = 40;
export const MAX_PHRASE_WORDS = 8;
const LANGUAGE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;
const CONTENT_KEY = /^[a-z][a-z0-9-]{0,95}$/;
const KEYS = ['format', 'level', 'language', 'phraseGroups', 'guidanceContentKey'];

/**
 * The one way text is made comparable, for phrases and questions alike: compatibility-normalised, lower case, invisible and control
 * characters removed, apostrophes dropped ("don't" is "dont"), every other mark a space, runs of spaces one. It does not translate,
 * stem or correct spelling.
 */
export function normaliseText(value: string): string {
  return asciiDigits(value)
    .normalize('NFKC')
    .toLowerCase()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/['’‘´`]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

const fail = (reason: string): never => {
  throw new SafetyTextRuleError(reason);
};
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Whether stored parameters claim this format, so other code can leave them alone without judging them. */
export function isTextRule(parameters: unknown): boolean {
  return isObject(parameters) && parameters.format === SAFETY_TEXT_RULE_FORMAT;
}

export function parseSafetyTextRule(value: unknown): SafetyTextRuleParameters {
  if (!isObject(value)) return fail('parameters are not an object');
  if (value.format !== SAFETY_TEXT_RULE_FORMAT) fail('unknown format');
  const unknown = Object.keys(value).filter((key) => !KEYS.includes(key));
  if (unknown.length) fail(`not part of the format: ${unknown.join(', ')}`);
  const level = TEXT_LEVELS.find((item) => item === value.level);
  if (!level) return fail('level is not one of the allowed values');
  if (typeof value.language !== 'string' || !LANGUAGE.test(value.language)) fail('language is missing or malformed');
  if (typeof value.guidanceContentKey !== 'string' || !CONTENT_KEY.test(value.guidanceContentKey)) fail('guidanceContentKey is missing or malformed');
  const groups = value.phraseGroups;
  if (!Array.isArray(groups) || groups.length === 0 || groups.length > MAX_GROUPS) return fail(`phraseGroups must hold 1 to ${MAX_GROUPS} groups`);
  const phraseGroups = groups.map((group) => {
    if (!Array.isArray(group) || group.length === 0 || group.length > MAX_PHRASES_PER_GROUP) return fail(`a group must hold 1 to ${MAX_PHRASES_PER_GROUP} phrases`);
    const phrases = group.map((phrase) => {
      if (typeof phrase !== 'string') return fail('a phrase is not text');
      const normal = normaliseText(phrase);
      const words = normal.split(' ').filter(Boolean).length;
      if (normal.length < 2 || normal.length > 80 || words > MAX_PHRASE_WORDS) return fail(`a phrase must be 2 to 80 characters and at most ${MAX_PHRASE_WORDS} words`);
      return normal;
    });
    if (new Set(phrases).size !== phrases.length) fail('a phrase is given twice in a group');
    return phrases;
  });
  return { format: SAFETY_TEXT_RULE_FORMAT, level, language: value.language as string, phraseGroups, guidanceContentKey: value.guidanceContentKey as string };
}
