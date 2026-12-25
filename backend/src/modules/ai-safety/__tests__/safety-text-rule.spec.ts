import { describe, expect, it } from 'vitest';

import { evaluateSafety } from '../../safety/safety-evaluator.js';
import { screenText } from '../ai-input-screen.js';
import { isTextRule, normaliseText, parseSafetyTextRule, SAFETY_TEXT_RULE_FORMAT } from '../safety-text-rule.js';

// Every phrase here is made up for the test: none is clinical content.
const valid = { format: SAFETY_TEXT_RULE_FORMAT, level: 'SAME_DAY', language: 'en', phraseGroups: [['red widget']], guidanceContentKey: 'synthetic-guidance' };

describe('safety-text-rule/1 (M13.3 stage A)', () => {
  it('reads a valid rule and stores phrases normalised', () => {
    const rule = parseSafetyTextRule({ ...valid, phraseGroups: [["Red  Widget!", "It's blue"], ['pain']] });
    expect(rule.phraseGroups).toEqual([['red widget', 'its blue'], ['pain']]);
    expect(isTextRule(valid)).toBe(true);
    expect(isTextRule({ format: 'safety-rule/1' })).toBe(false);
    expect(isTextRule(null)).toBe(false);
  });

  it.each([
    ['not an object', 'x'],
    ['unknown format', { ...valid, format: 'safety-text-rule/2' }],
    ['unknown key', { ...valid, extra: 1 }],
    ['bad level', { ...valid, level: 'SAFE' }],
    ['bad language', { ...valid, language: 'English' }],
    ['missing key', { ...valid, guidanceContentKey: 'Bad Key' }],
    ['no groups', { ...valid, phraseGroups: [] }],
    ['too many groups', { ...valid, phraseGroups: [['aa'], ['bb'], ['cc'], ['dd'], ['ee']] }],
    ['empty group', { ...valid, phraseGroups: [[]] }],
    ['non-text phrase', { ...valid, phraseGroups: [[1]] }],
    ['one-letter phrase', { ...valid, phraseGroups: [['a']] }],
    ['too many words', { ...valid, phraseGroups: [['a b c d e f g h i']] }],
    ['phrase twice', { ...valid, phraseGroups: [['red widget', 'Red Widget']] }],
    ['too long', { ...valid, phraseGroups: [['x'.repeat(81)]] }],
  ])('refuses %s', (_name, value) => {
    expect(() => parseSafetyTextRule(value)).toThrow(/SAFETY_TEXT_RULE_INVALID/);
  });

  it('makes text comparable the same way for phrases and questions', () => {
    expect(normaliseText("I DON’T feel   well!!")).toBe('i dont feel well');
    expect(normaliseText('red\u200b wid\u00adget')).toBe('red widget');
    expect(normaliseText('ＲＥＤ　ＷＩＤＧＥＴ')).toBe('red widget');
    expect(normaliseText('a\u202eb')).toBe('ab');
  });

  it('holds no phrase, level text or guidance in its own source', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../safety-text-rule.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/chest|suicid|bleed|hurt myself|ambulance|emergency number/i);
  });

  it('is applied by the screening engine on the normalised question', () => {
    const rules = [{ key: 'r', version: 1, parameters: parseSafetyTextRule(valid) }];
    expect(screenText('I saw a RED, widget.', rules, 'en').state).toBe('MATCHED');
  });

  it('is left alone by the structured evaluator: a saved record is not "unreadable" because a text rule exists', () => {
    const record = { subject: 'symptom' as const, ownerId: 'u', termCode: 'HEADACHE', severity: 'SEVERE' as const, painScore: null, painLocations: [] };
    const withText = evaluateSafety(record as never, [{ key: 't', version: 1, parameters: valid }], { pregnancyRecorded: false });
    const without = evaluateSafety(record as never, [], { pregnancyRecorded: false });
    expect(withText).toEqual(without);
    expect(withText.notAssessed).not.toContain('RULE_UNREADABLE');
  });
});
