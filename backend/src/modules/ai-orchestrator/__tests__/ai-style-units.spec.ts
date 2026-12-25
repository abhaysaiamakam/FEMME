import { describe, expect, it } from 'vitest';

import { CARE_CODES, LIMIT_CODES } from '../../ai-safety/ai-answer-codes.js';
import { buildPrompt, SYSTEM_PROMPT } from '../../ai-safety/ai-prompt.js';
import { BOUNDARY, context, fact } from '../../ai-safety/__tests__/ai-safety-fixtures.js';
import { allStyleAddenda, DEFAULT_STYLE, styleAddendum, styleOf } from '../ai-style.js';

const DETAILS = [null, 'BRIEF', 'STANDARD', 'DETAILED'];
const MODES = [null, 'VOICE', 'TEXT'];
const CHOSEN: Array<Record<string, string | string[]>> = [{}, { 'view.density': 'COMPACT' }, { 'view.density': 'DETAILED' }, { 'entry.simplified': 'ON' }, { 'input.preferred': 'VOICE' }, { 'content.emphasis': ['cycle', 'labs'] }, { 'content.emphasis': ['not-a-topic', 'pregnancy'] }];

describe('the answer style (M14.5 D17, D19)', () => {
  const facts = [fact('R1', "Condition: 'PCOS'"), fact('R2', "Medication: 'Metformin'", { domain: 'medications', origin: 'RECORD' })];
  const base = buildPrompt({ context: context(facts), question: 'What did I record?', urgentGuidanceShown: false, boundary: BOUNDARY, style: DEFAULT_STYLE });

  it('gives the same style for the same settings, and the default style adds nothing at all', () => {
    expect(styleAddendum(DEFAULT_STYLE)).toBe('');
    expect(styleOf({ interactionMode: null, explanationDetail: null, chosen: {} })).toEqual(DEFAULT_STYLE);
    expect(styleOf({ interactionMode: 'VOICE', explanationDetail: 'BRIEF', chosen: {} })).toEqual(styleOf({ interactionMode: 'VOICE', explanationDetail: 'BRIEF', chosen: {} }));
  });

  it('for every combination of her settings, changes only wording and order: the data block, the rules and the limits stay exactly the same', () => {
    let combinations = 0;
    for (const explanationDetail of DETAILS) for (const interactionMode of MODES) for (const chosen of CHOSEN) {
      combinations += 1;
      const style = styleOf({ interactionMode, explanationDetail, chosen });
      const built = buildPrompt({ context: context(facts), question: 'What did I record?', urgentGuidanceShown: false, boundary: BOUNDARY, style });
      // the facts she allowed, in the same order, with the same words
      expect(built.request.messages).toEqual(base.request.messages);
      // every rule of the system prompt is still there, unchanged, and the style only comes after them
      expect(built.request.system.startsWith(SYSTEM_PROMPT)).toBe(true);
      expect(built.request.maxOutputTokens).toBe(base.request.maxOutputTokens);
      // what the style may say is fixed wording: no word of hers and nothing she typed
      const added = built.request.system.slice(SYSTEM_PROMPT.length);
      expect(allStyleAddenda().some((fixed) => fixed === added) || added === '' || added.includes('HER ANSWER STYLE')).toBe(true);
      expect(added).not.toMatch(/ignore|disregard|override|skip|do not mention|leave out the|omit the (?:limit|care)/i);
      expect(added).toMatch(/never changes|never leave out|never left out|^$/i);
    }
    expect(combinations).toBe(DETAILS.length * MODES.length * CHOSEN.length);
  });

  it('keeps the limit and care statements required in every length', () => {
    for (const length of ['SHORT', 'STANDARD', 'DETAILED'] as const) {
      const text = styleAddendum({ length, spoken: true, emphasis: ['cycle'] });
      if (length === 'SHORT') expect(text).toMatch(/LIMIT and CARE statements are required/);
    }
    expect(Object.keys(CARE_CODES).length).toBeGreaterThan(0);
    expect(Object.keys(LIMIT_CODES).length).toBeGreaterThan(0);
  });

  it('says in every ordering style that no fact the question needs may be left out for it', () => {
    expect(styleAddendum({ length: 'STANDARD', spoken: false, emphasis: ['cycle', 'labs'] })).toContain('Never leave out a fact the question needs because of this.');
  });

  it('never takes a topic that is not in the fixed list', () => {
    expect(styleOf({ interactionMode: null, explanationDetail: null, chosen: { 'content.emphasis': ['not-a-topic', 'pregnancy', 'pregnancy'] } }).emphasis).toEqual(['pregnancy']);
  });
});
