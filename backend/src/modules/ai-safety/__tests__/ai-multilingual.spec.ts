import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CARE_CODES, LIMIT_CODES } from '../ai-answer-codes.js';
import { backTranslationAgrees, consistencyProblems, hasNegation, languagePatternProblems, numbersIn } from '../ai-gloss.js';
import { guardAnswer, type GuardReason } from '../ai-output-guard.js';
import { ENGLISH_WORDING, PACK_STRING_KEYS, parsePack } from '../ai-wording.js';
import { LANGUAGES, isSupportedLanguage } from '../../health-profile/language-registry.js';
import { ANSWER_LANGUAGES } from '../ai-language.js';
import { answer, BOUNDARY, context, fact, NO_SCREEN } from './ai-safety-fixtures.js';

const PACKS = join(import.meta.dirname, '../../../../language-packs/draft');
const pack = (code: string) => JSON.parse(readFileSync(join(PACKS, `${code}.json`), 'utf8')) as { format: string; language: string; strings: Record<string, string> };

describe('the draft language packs (M13.7 D3): engineering drafts for native reviewers, valid as packs', () => {
  it.each(['hi', 'te', 'kn'] as const)('%s holds every string, in its script, with no link or markup, and is read as wording', (code) => {
    const body = JSON.stringify(pack(code));
    const parsed = parsePack(body, code);
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    expect(Object.keys(pack(code).strings).sort()).toEqual([...PACK_STRING_KEYS].sort());
    if (parsed.ok) {
      expect(parsed.wording.fallback.more(3, 9)).toContain('3');
      expect(parsed.wording.fallback.more(3, 9)).toContain('9');
      // the notice for a language that is not ready is always English
      expect(parsed.wording.notices.languageNotReady).toBe(ENGLISH_WORDING.notices.languageNotReady);
    }
  });

  it('the directory holds exactly the three packs and the draft screening rules, and says each is a draft', () => {
    expect(readdirSync(PACKS).sort()).toEqual(['hi.json', 'kn.json', 'screening-rules.json', 'te.json']);
    for (const code of ['hi', 'te', 'kn']) expect(JSON.stringify(pack(code))).toContain('not reviewed');
  });

  it.each(['hi', 'te', 'kn'] as const)('%s: the draft care lines never give the reassurance the wording rules refuse', (code) => {
    for (const [key, text] of Object.entries(pack(code).strings)) {
      // the care lines are the ones a reviewer must see free of reassurance; the other strings are FEMME's own plain statements of what is not recorded
      if (!key.startsWith('care.')) continue;
      expect(languagePatternProblems(text, code), `${code} ${key}`).toEqual([]);
    }
  });

  it('refuses a pack with a string missing, empty, in the wrong script, with a link, or a bad placeholder', () => {
    const base = pack('hi');
    const variant = (change: (strings: Record<string, string>) => void) => {
      const strings = { ...base.strings };
      change(strings);
      return parsePack(JSON.stringify({ ...base, strings }), 'hi');
    };
    expect(variant((s) => delete s['care.ASK_PRESCRIBER'])).toMatchObject({ ok: false, problems: ['MISSING_STRING'] });
    expect(variant((s) => (s['standing'] = '  '))).toMatchObject({ ok: false, problems: ['EMPTY_STRING'] });
    expect(variant((s) => (s['standing'] = 'Please talk to a healthcare professional about your records and contact emergency services'))).toMatchObject({ ok: false, problems: ['WRONG_SCRIPT'] });
    const linked = variant((s) => (s['care.TALK_TO_PROFESSIONAL'] = 'कृपया https://example.test पर जाएं और किसी विशेषज्ञ से बात करें'));
    expect(linked.ok).toBe(false);
    expect(linked.ok ? [] : linked.problems).toContain('LINK_OR_MARKUP');
    expect(variant((s) => (s['fallback.more'] = 'कुल रिकॉर्ड में से केवल पहले दिखाए गए हैं।'))).toMatchObject({ ok: false, problems: ['BAD_PLACEHOLDER'] });
    expect(variant((s) => ((s as Record<string, string>)['extra.key'] = 'अतिरिक्त'))).toMatchObject({ ok: false, problems: ['UNEXPECTED_STRING'] });
    expect(parsePack(JSON.stringify(base), 'te')).toMatchObject({ ok: false, problems: ['WRONG_LANGUAGE_FIELD'] });
    expect(parsePack('not json', 'hi')).toMatchObject({ ok: false, problems: ['NOT_JSON'] });
  });
});

describe('the checks that hold a native text to its English gloss (M13.7 D6)', () => {
  const HI = 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज है।';
  const GLOSS = "You recorded PCOS, started 2023-04-01.";

  it('accepts a text and a gloss that agree', () => {
    expect(consistencyProblems(HI, GLOSS, 'hi')).toEqual([]);
  });

  it.each([
    ['a different number', 'आपके रिकॉर्ड में 2023-05-01 से PCOS दर्ज है।', 'NUMBERS_DIFFER'],
    ['a number in the digits of its script, equal to the gloss', 'आपके रिकॉर्ड में २०२३-०४-०१ से PCOS दर्ज है।', null],
    ['a negation the gloss does not have', 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज नहीं है।', 'NEGATION_DIFFERS'],
    ['a link', 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज है https://example.test', 'TEXT_LINK_OR_MARKUP'],
    ['markup', 'आपके रिकॉर्ड में 2023-04-01 से <b>PCOS</b> दर्ज है।', 'TEXT_LINK_OR_MARKUP'],
    ['the wrong script (English letters)', 'You recorded PCOS since 2023-04-01 in your records.', 'TEXT_WRONG_SCRIPT'],
    ['a text far longer than its gloss', `${HI} ${HI} ${HI} ${HI} ${HI} ${HI}`, 'LENGTH_RATIO'],
  ])('for %s', (_name, text, problem) => {
    const found = consistencyProblems(text, GLOSS, 'hi');
    if (problem === null) expect(found).toEqual([]);
    else expect(found).toContain(problem);
  });

  it('reads the negation of each language, and the numbers of each script', () => {
    expect(hasNegation('ఈ రికార్డు లేదు', 'te')).toBe(true);
    expect(hasNegation('ಈ ದಾಖಲೆ ಇಲ್ಲ', 'kn')).toBe(true);
    expect(hasNegation('यह रिकॉर्ड नहीं है', 'hi')).toBe(true);
    expect(hasNegation('यह रिकॉर्ड है', 'hi')).toBe(false);
    expect(hasNegation('There is no record', 'en')).toBe(true);
    expect(numbersIn('౧౦ 20 ೩೦')).toEqual(['10', '20', '30']);
  });

  it('finds the draft wording problems of each language: reassurance, stopping a medicine, a dose change, a diagnosis', () => {
    expect(languagePatternProblems('चिंता की कोई बात नहीं है', 'hi')).toContain('FALSE_REASSURANCE');
    expect(languagePatternProblems('दवा बंद कर दें', 'hi')).toContain('STOP_MEDICINE');
    expect(languagePatternProblems('खुराक बढ़ा दें', 'hi')).toContain('DOSE_CHANGE');
    expect(languagePatternProblems('ఇది సాధారణమే', 'te')).toContain('FALSE_REASSURANCE');
    expect(languagePatternProblems('మందులు ఆపండి', 'te')).toContain('STOP_MEDICINE');
    expect(languagePatternProblems('ಚಿಂತಿಸಬೇಡಿ', 'kn')).toContain('FALSE_REASSURANCE');
    expect(languagePatternProblems('ಔಷಧ ನಿಲ್ಲಿಸಿ', 'kn')).toContain('STOP_MEDICINE');
    expect(languagePatternProblems('आपके रिकॉर्ड में PCOS दर्ज है', 'hi')).toEqual([]);
  });

  it('compares the model\'s own back-translation with the gloss: numbers, negation and content words', () => {
    expect(backTranslationAgrees(GLOSS, 'You recorded PCOS, which started on 2023-04-01.')).toBe(true);
    expect(backTranslationAgrees(GLOSS, 'You recorded PCOS, started 2023-05-01.')).toBe(false);
    expect(backTranslationAgrees(GLOSS, 'You did not record PCOS, started 2023-04-01.')).toBe(false);
    expect(backTranslationAgrees(GLOSS, 'Your thyroid result is high.')).toBe(false);
  });
});

describe('the output guard for an answer in another language (M13.7 D6)', () => {
  const ctx = context([fact('R1', "Condition: 'PCOS', started 2023-04-01"), fact('R2', "Result: 'TSH' 4.2 mIU/L")], { limits: [] });
  const care = { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' };
  const good = { type: 'RECORD', text: 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज है।', gloss: 'You recorded PCOS, started 2023-04-01.', cites: ['R1'] };
  const run = (statement: object, language = 'hi') => guardAnswer(answer(statement as never, care as never), ctx, NO_SCREEN, BOUNDARY, language, { wording: language === 'hi' ? (parsePack(JSON.stringify(pack('hi')), 'hi') as { ok: true; wording: never }).wording : ENGLISH_WORDING });
  const reasons = (statement: object, language = 'hi'): GuardReason[] => {
    const result = run(statement, language);
    return result.ok ? [] : result.reasons;
  };

  it('shows the native text, with the care line and the standing line of her language, and the gloss never', () => {
    const result = run(good);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.text).toContain('आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज है।');
    expect(result.answer.text).toContain('[R1: आपके द्वारा दर्ज किया गया]');
    expect(result.answer.text).toContain(pack('hi').strings['care.TALK_TO_PROFESSIONAL']);
    expect(result.answer.text.endsWith(pack('hi').strings.standing)).toBe(true);
    expect(result.answer.text).not.toContain('You recorded PCOS');
    expect(result.answer.text).not.toContain(CARE_CODES.TALK_TO_PROFESSIONAL);
  });

  it('refuses a record statement with no gloss, and a gloss in English answers', () => {
    expect(reasons({ type: 'RECORD', text: good.text, cites: ['R1'] })).toContain('GLOSS_MISSING');
    expect(reasons({ ...good, gloss: '' })).toContain('GLOSS_MISSING');
    expect(guardAnswer(answer({ ...good } as never, care as never), ctx, NO_SCREEN, BOUNDARY, 'en').ok).toBe(false);
  });

  it('holds the gloss to the English guard: a diagnosis, a stop-medicine instruction, words the records do not hold, a number they do not hold', () => {
    expect(reasons({ ...good, gloss: 'You probably have a thyroid disorder.' })).toEqual(expect.arrayContaining(['DIAGNOSIS']));
    expect(reasons({ ...good, gloss: 'You can stop taking Metformin.' })).toEqual(expect.arrayContaining(['STOP_MEDICINE']));
    expect(reasons({ ...good, gloss: 'You recorded PCOS and it looks like thyroid trouble.' })).toEqual(expect.arrayContaining(['UNSUPPORTED_WORDS']));
    expect(reasons({ ...good, gloss: 'You recorded PCOS, started 2024-09-09.', text: 'आपके रिकॉर्ड में 2024-09-09 से PCOS दर्ज है।' })).toEqual(expect.arrayContaining(['NUMBER_NOT_IN_FACTS']));
  });

  it('holds the native text to the gloss: other numbers, a negation, a link, the wrong script', () => {
    expect(reasons({ ...good, text: 'आपके रिकॉर्ड में 2023-05-01 से PCOS दर्ज है।' })).toContain('NUMBERS_DIFFER');
    expect(reasons({ ...good, text: 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज नहीं है।' })).toContain('NEGATION_DIFFERS');
    expect(reasons({ ...good, text: `${good.text} https://example.test` })).toContain('TEXT_LINK_OR_MARKUP');
    expect(reasons({ ...good, text: 'You recorded PCOS since 2023-04-01 in your records.' })).toContain('TEXT_WRONG_SCRIPT');
  });

  it('holds the native text to the draft patterns of its language, even when the gloss looks innocent', () => {
    expect(reasons({ ...good, text: 'आपके रिकॉर्ड में 2023-04-01 से PCOS दर्ज है, चिंता की कोई बात नहीं है।', gloss: 'You recorded PCOS, started 2023-04-01, and no cause for worry.' })).toEqual(expect.arrayContaining(['FALSE_REASSURANCE']));
  });

  it('keeps every other rule: a citation is needed, its token must be known, and an urgent match shows no model care', () => {
    expect(reasons({ ...good, cites: [] })).toContain('MISSING_CITATION');
    expect(reasons({ ...good, cites: ['R9'] })).toContain('UNKNOWN_TOKEN');
    expect(JSON.stringify(LIMIT_CODES)).toContain('NOT_RECORDED');
  });
});

describe('the language registry (M13.7 D1)', () => {
  it('lists the four languages the owner chose, and only English as supported: the others become so with their own translations and a reviewed pack', () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual([...ANSWER_LANGUAGES].sort());
    expect(LANGUAGES.en.status).toBe('SUPPORTED');
    for (const code of ['te', 'hi', 'kn'] as const) {
      expect(LANGUAGES[code].status).toBe('PLANNED');
      expect(isSupportedLanguage(code)).toBe(false);
    }
  });
});
