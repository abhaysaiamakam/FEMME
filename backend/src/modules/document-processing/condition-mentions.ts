import { isModuleConditionCode } from '../vocabularies/module-conditions.js';

export interface ReadMention {
  conditionCode: string;
  sentence: string;
  sourcePage: number;
  rulesVersion: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What the intelligence service found (M5.7). Untrusted like every other hint: a mention that does not fit is dropped,
 * never repaired, only a condition FEMME knows is kept, and there is at most one of each.
 */
export function readConditionMentions(data: unknown, pageCount: number): ReadMention[] {
  if (!isRecord(data) || !Array.isArray(data.conditionMentions)) return [];
  const rulesVersion = data.conditionRulesVersion;
  if (typeof rulesVersion !== 'string' || !/^[a-z0-9./-]{1,64}$/i.test(rulesVersion)) return [];
  const found = new Map<string, ReadMention>();
  for (const entry of data.conditionMentions.slice(0, 32)) {
    if (!isRecord(entry)) continue;
    const { code, sentence, sourcePage } = entry;
    if (typeof code !== 'string' || !isModuleConditionCode(code) || found.has(code)) continue;
    if (typeof sentence !== 'string' || sentence.trim().length === 0 || sentence.length > 240 || sentence.includes('\u0000')) continue;
    if (!Number.isSafeInteger(sourcePage) || (sourcePage as number) < 1 || (sourcePage as number) > pageCount) continue;
    found.set(code, { conditionCode: code, sentence, sourcePage: sourcePage as number, rulesVersion });
  }
  return [...found.values()];
}

/** The extraction answer as it is kept: without the sentences, which live only in their own table (M5.7). */
export function withoutConditionMentions<T extends Record<string, unknown>>(data: T): Omit<T, 'conditionMentions' | 'conditionRulesVersion'> {
  const { conditionMentions: _mentions, conditionRulesVersion: _rules, ...rest } = data;
  void _mentions;
  void _rules;
  return rest;
}
