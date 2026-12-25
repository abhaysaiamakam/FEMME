import { describe, expect, it, vi } from 'vitest';

import { screenText, type TextRuleInput } from '../ai-input-screen.js';
import { AiInputScreenService } from '../ai-input-screen.service.js';
import { SAFETY_TEXT_RULE_FORMAT, type TextLevel } from '../safety-text-rule.js';

// Made-up rules and phrases: none is clinical.
const rule = (key: string, level: TextLevel, phraseGroups: string[][], extra: Record<string, unknown> = {}): TextRuleInput => ({
  key,
  version: 1,
  parameters: { format: SAFETY_TEXT_RULE_FORMAT, level, language: 'en', phraseGroups, guidanceContentKey: `guidance-${key}`, ...extra },
});

describe('input screen (M13.3 stage A, AC1)', () => {
  const rules = [
    rule('d-blue-alarm', 'EMERGENCY_NOW', [['blue alarm', 'blue siren']]),
    rule('b-green-and-loud', 'SAME_DAY', [['green'], ['loud', 'noisy']]),
    rule('a-grey-note', 'CONTACT_CLINICIAN', [['grey note']]),
    rule('c-crisis-word', 'CRISIS', [['purple storm']]),
  ];

  it('matches a phrase of every group, ignoring case, punctuation, spacing and invisible characters', () => {
    expect(screenText('There is a BLUE-alarm!', rules, 'en').matches.map((m) => m.ruleKey)).toEqual(['d-blue-alarm']);
    expect(screenText('b\u200blue   siren', rules, 'en').state).toBe('MATCHED');
    expect(screenText('it is green and very noisy', rules, 'en').matches.map((m) => m.ruleKey)).toEqual(['b-green-and-loud']);
  });

  it('needs every group, and whole words', () => {
    expect(screenText('it is green', rules, 'en').state).toBe('NOT_ASSESSED');
    expect(screenText('a bluealarmist and a blue alarmed person', rules, 'en').state).toBe('NOT_ASSESSED');
  });

  it('orders what matched by urgency, then by key', () => {
    const result = screenText('grey note, purple storm, blue alarm, green and loud', rules, 'en');
    expect(result.matches.map((m) => m.ruleKey)).toEqual(['d-blue-alarm', 'c-crisis-word', 'b-green-and-loud', 'a-grey-note']);
    expect(result.level).toBe('EMERGENCY_NOW');
    expect(screenText('purple storm and grey note', rules, 'en').level).toBe('CRISIS');
  });

  it('still matches a negated phrase: the safe direction', () => {
    expect(screenText('there is no blue alarm', rules, 'en').state).toBe('MATCHED');
  });

  it('never says a question is safe (D4)', () => {
    const none = screenText('what is for lunch', rules, 'en');
    expect(none).toEqual({ state: 'NOT_ASSESSED', level: null, matches: [], reasons: ['NO_PHRASE_MATCHED'] });
    expect(JSON.stringify([none, screenText('x', [], 'en'), screenText('x', rules, 'fr')])).not.toMatch(/safe|not urgent|ok\b|fine|normal/i);
  });

  it('says why nothing was assessed', () => {
    expect(screenText('x', [], 'en').reasons).toEqual(['NO_APPROVED_TEXT_RULES']);
    expect(screenText('blue alarm', rules, 'fr').reasons).toEqual(['LANGUAGE_NOT_COVERED']);
    const broken: TextRuleInput = { key: 'b', version: 1, parameters: { format: SAFETY_TEXT_RULE_FORMAT, level: 'NOPE' } };
    expect(screenText('x', [broken], 'en').reasons).toEqual(['RULE_UNREADABLE']);
    expect(screenText('x', [broken, ...rules], 'en').reasons).toEqual(['NO_PHRASE_MATCHED', 'RULE_UNREADABLE']);
  });

  it('reports a match even when another rule cannot be read', () => {
    const broken: TextRuleInput = { key: 'b', version: 1, parameters: { format: SAFETY_TEXT_RULE_FORMAT } };
    const result = screenText('blue alarm', [broken, ...rules], 'en');
    expect(result.state).toBe('MATCHED');
    expect(result.reasons).toEqual(['RULE_UNREADABLE']);
  });

  it('ignores structured safety rules and unrelated parameters', () => {
    const structured: TextRuleInput = { key: 's', version: 1, parameters: { format: 'safety-rule/1', subject: 'bleeding' } };
    expect(screenText('x', [structured], 'en').reasons).toEqual(['NO_APPROVED_TEXT_RULES']);
  });

  it('tries every approved rule whatever language it is written in, so no one can switch the screen off by naming a language (M13.7 F1)', () => {
    const hindi = rule('hi', 'EMERGENCY_NOW', [['blue alarm']], { language: 'hi' });
    for (const language of ['en', 'hi', 'xx', 'fr']) expect(screenText('blue alarm', [hindi], language).state, language).toBe('MATCHED');
    expect(screenText('blue alarm', [hindi], 'en').matches[0]).toMatchObject({ language: 'hi', ruleKey: 'hi' });
  });

  it('still says when no rule is written in her language, and never calls that safe', () => {
    const hindi = rule('hi', 'EMERGENCY_NOW', [['blue alarm']], { language: 'hi' });
    const none = screenText('what is for lunch', [hindi], 'en');
    expect(none).toEqual({ state: 'NOT_ASSESSED', level: null, matches: [], reasons: ['LANGUAGE_NOT_COVERED', 'NO_PHRASE_MATCHED'] });
  });
});

describe('input screen service (M13.3 stage A, AC2)', () => {
  const build = (approved: unknown[] | Error, contentGet = vi.fn(), helpAnswer = vi.fn()) => {
    const rules = { approvedSafetyRules: vi.fn(async () => { if (approved instanceof Error) throw approved; return approved; }) };
    const service = new AiInputScreenService(rules as never, { get: contentGet } as never, { answer: helpAnswer } as never);
    return { service, contentGet, helpAnswer };
  };
  const approved = (r: TextRuleInput) => ({ id: 'v', key: r.key, version: r.version, parameters: r.parameters });
  const alarm = approved(rule('blue-alarm', 'EMERGENCY_NOW', [['blue alarm']]));

  it('fetches reviewed guidance and help only when something matched', async () => {
    const { service, contentGet, helpAnswer } = build([alarm], vi.fn(async () => ({ title: 'T', body: 'Reviewed words' })), vi.fn(async () => ({ state: 'VERIFIED', resources: [] })));
    const none = await service.screen('lunch');
    expect(none.state).toBe('NOT_ASSESSED');
    expect(contentGet).not.toHaveBeenCalled();
    expect(helpAnswer).not.toHaveBeenCalled();
    const hit = await service.screen('blue alarm now');
    expect(hit.guidance).toEqual([{ key: 'guidance-blue-alarm', title: 'T', body: 'Reviewed words', clinicallyReviewed: true }]);
    expect(helpAnswer).toHaveBeenCalledWith('in', 'en');
  });

  it('names guidance that cannot be served and invents none', async () => {
    const { service } = build([alarm], vi.fn(async () => { throw new Error('not found'); }), vi.fn(async () => ({ state: 'NONE_VERIFIED', resources: [] })));
    const hit = await service.screen('blue alarm');
    expect(hit.state).toBe('MATCHED');
    expect(hit.guidance).toEqual([]);
    expect(hit.guidanceMissing).toEqual(['guidance-blue-alarm']);
  });

  it('keeps the match when help resources fail', async () => {
    const { service } = build([alarm], vi.fn(async () => ({ title: 'T', body: 'B' })), vi.fn(async () => { throw new Error('down'); }));
    const hit = await service.screen('blue alarm');
    expect(hit.state).toBe('MATCHED');
    expect(hit.help).toBeNull();
  });

  it('is not assessed, never safe, when the rules cannot be read, and logs no question text', async () => {
    const { service } = build(new Error('database down: SECRETWORDS'));
    const warn = vi.spyOn((service as unknown as { logger: { warn: (m: unknown) => void } }).logger, 'warn').mockImplementation(() => undefined);
    const result = await service.screen('SECRETWORDS blue alarm');
    expect(result).toMatchObject({ state: 'NOT_ASSESSED', reasons: ['CHECK_FAILED'], guidance: [], help: null });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRETWORDS/);
  });
});
