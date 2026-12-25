import { describe, expect, it } from 'vitest';

import { asciiDigits, detectLanguage, resolveLanguage, type AnswerLanguage } from '../ai-language.js';
import { normaliseText } from '../safety-text-rule.js';

const readyOnly = (...ready: AnswerLanguage[]) => (language: AnswerLanguage) => ready.includes(language);

describe('which language a message is written in (M13.7 D2)', () => {
  it.each([
    ['What does my thyroid report mean?', 'en'],
    ['Why do I get headaches around my period?', 'en'],
    ['मेरे सिरदर्द के बारे में बताइए', 'hi'],
    ['मुझे पेट में बहुत दर्द हो रहा है', 'hi'],
    ['నా తలనొప్పి గురించి చెప్పండి', 'te'],
    ['నాకు కడుపులో చాలా నొప్పిగా ఉంది', 'te'],
    ['ನನ್ನ ತಲೆನೋವಿನ ಬಗ್ಗೆ ಹೇಳಿ', 'kn'],
    ['ನನಗೆ ಹೊಟ್ಟೆ ನೋವು ಇದೆ', 'kn'],
    // a name, a medicine or a test written in Latin letters inside a sentence of her language
    ['मेरे zzcond193cd8cf के बारे में बताइए', 'hi'],
    ['నా metformin గురించి చెప్పండి', 'te'],
    ['ನನ್ನ TSH ಬಗ್ಗೆ ಹೇಳಿ', 'kn'],
    ['What does my TSH result of 4.2 mean for me, నా', 'en'],
  ])('reads %j as %s', (text, language) => {
    expect(detectLanguage(text).language).toBe(language);
  });

  it.each([
    ['mujhe bahut dard ho raha hai aur bukhar bhi hai', 'hi'],
    ['mera sir dard kar raha hai kya karna chahiye', 'hi'],
    ['naaku tala noppi ga undi ela undi cheppandi', 'te'],
    ['naaku kadupu noppi undi chala jwaram kuda', 'te'],
    ['nanage tale novu ide hege helri', 'kn'],
    ['nanage hotte novu tumba ide', 'kn'],
  ])('reads romanised %j as %s', (text, language) => {
    const found = detectLanguage(text);
    expect(found).toMatchObject({ language, romanised: true, script: 'LATIN' });
  });

  it('does not take plain English for a romanised language', () => {
    for (const text of ['I have a sir at work who asks about my period', 'Is my cycle normal? I take my medicine every day', 'my report shows a result in the normal range']) expect(detectLanguage(text).language, text).toBe('en');
  });

  it('reads a mixed message by its dominant script, and says it is mixed', () => {
    const telugu = detectLanguage('నా periods ఈ నెల late అయ్యాయి, what should I do? నాకు చాలా tension గా ఉంది');
    expect(telugu.mixed).toBe(true);
    const english = detectLanguage('My period is late and నాకు భయంగా ఉంది');
    expect(['en', 'te']).toContain(english.language);
    expect(detectLanguage('what is my TSH and మీ report లో ఏముంది').mixed).toBe(true);
  });

  it('names another script or language as such, and nothing at all as unknown', () => {
    expect(detectLanguage('எனக்கு தலைவலி இருக்கிறது').language).toBe('other');
    expect(detectLanguage('عندي صداع شديد').language).toBe('other');
    expect(detectLanguage('12345 ... ?!').language).toBe('unknown');
    expect(detectLanguage('').language).toBe('unknown');
  });

  it('reads the digits of Devanagari, Telugu and Kannada as ASCII digits, and the screen normalises them the same way', () => {
    expect(asciiDigits('१०२ ౩౭౨ ೫೬೯ 12')).toBe('102 372 569 12');
    expect(normaliseText('तापमान १०२ है')).toContain('102');
    expect(normaliseText('जो\u200dड़ నొ\u200cప్పి')).not.toMatch(/[\u200c\u200d]/);
  });
});

describe('the language of one answer (M13.7 D2)', () => {
  it('follows the message, so a woman can change language in mid-conversation', () => {
    const ready = readyOnly('en', 'te', 'hi', 'kn');
    expect(resolveLanguage(detectLanguage('मेरे सिरदर्द के बारे में बताइए'), 'en', ready)).toMatchObject({ language: 'hi', notice: 'NONE' });
    expect(resolveLanguage(detectLanguage('What about my period?'), 'hi', ready)).toMatchObject({ language: 'en', notice: 'NONE' });
    expect(resolveLanguage(detectLanguage('నా తలనొప్పి గురించి చెప్పండి'), 'hi', ready)).toMatchObject({ language: 'te', notice: 'NONE' });
    expect(resolveLanguage(detectLanguage('nanage tale novu ide hege helri'), 'en', ready)).toMatchObject({ language: 'kn', romanised: true, notice: 'NONE' });
  });

  it('says when her language is not ready, and when it is not one of the four, and never guesses', () => {
    expect(resolveLanguage(detectLanguage('నా తలనొప్పి గురించి చెప్పండి'), 'en', readyOnly('en'))).toMatchObject({ language: 'en', detected: 'te', notice: 'LANGUAGE_NOT_READY' });
    expect(resolveLanguage(detectLanguage('எனக்கு தலைவலி இருக்கிறது'), 'en', readyOnly('en', 'hi'))).toMatchObject({ language: 'en', notice: 'UNSUPPORTED_LANGUAGE' });
  });

  it('uses her preference only for a message that has no language of its own, and only when that language is ready', () => {
    expect(resolveLanguage(detectLanguage('12345'), 'hi', readyOnly('en', 'hi'))).toMatchObject({ language: 'hi', notice: 'NONE' });
    expect(resolveLanguage(detectLanguage('12345'), 'hi', readyOnly('en'))).toMatchObject({ language: 'en', notice: 'NONE' });
  });
});
