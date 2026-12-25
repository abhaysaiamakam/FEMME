import { describe, expect, it } from 'vitest';

import { CandidateError } from '../candidate.js';
import { lintAllRendered, lintAllTemplates, lintPointer, lintSpoken, lintText } from '../copy/gate.js';
import { pointer, render } from '../copy/render.js';
import { LANGUAGES, POINTER, TOPICS, TOPIC_CODES, WORDING, type Language } from '../copy/templates.js';
import { KIND_KEYS } from '../proactive-kinds.js';

/** M14.4 D32 (PRO-064): the copy gate over every template in four languages, and over every rendered line. */
const SCRIPT: Record<Exclude<Language, 'en'>, RegExp> = { hi: /[\u0900-\u097F]/, te: /[\u0C00-\u0C7F]/, kn: /[\u0C80-\u0CFF]/ };
const placeholders = (text: string) => [...text.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).sort();

describe('every proactive wording passes the gate', () => {
  it('has no violation in any template, in any language', () => expect(lintAllTemplates()).toEqual([]));
  it('has no violation in any rendered line, for every kind, language and topic', () => expect(lintAllRendered()).toEqual([]));
});

describe('the gate catches what it exists to catch, in every language', () => {
  const must: Record<Language, Record<string, string>> = {
    en: { DIAGNOSIS: 'This is a sign of a thyroid problem, you probably have it.', TREATMENT: 'You should stop taking your tablet.', CAUSAL: 'Your headaches are caused by poor sleep.', URGENCY: 'Act now, this is urgent.', GUILT: 'You missed your streak again.', ENGAGEMENT: 'You opened the app 5 times in a row.' },
    hi: { DIAGNOSIS: 'यह निदान दिखाता है।', TREATMENT: 'आज ही दवा बंद करें।', CAUSAL: 'यह नींद की कमी के कारण हुआ।', URGENCY: 'यह तुरंत देखें।', GUILT: 'आपकी स्ट्रीक टूट गई।' },
    te: { DIAGNOSIS: 'ఇది రోగ నిర్ధారణ చూపిస్తుంది.', TREATMENT: 'మందులు తీసుకోండి.', CAUSAL: 'ఇది నిద్ర లేమి కారణంగా జరిగింది.', URGENCY: 'దీన్ని వెంటనే చూడండి.', GUILT: 'మీ స్ట్రీక్ పోయింది.' },
    kn: { DIAGNOSIS: 'ಇದು ರೋಗನಿರ್ಣಯ ತೋರಿಸುತ್ತದೆ.', TREATMENT: 'ಔಷಧಿ ನಿಲ್ಲಿಸಿ.', CAUSAL: 'ಇದು ನಿದ್ರೆಯ ಕೊರತೆಯ ಕಾರಣದಿಂದ ಆಯಿತು.', URGENCY: 'ಇದನ್ನು ತಕ್ಷಣ ನೋಡಿ.', GUILT: 'ನಿಮ್ಮ ಸ್ಟ್ರೀಕ್ ಮುರಿಯಿತು.' },
  };
  for (const language of LANGUAGES) {
    for (const [rule, text] of Object.entries(must[language])) {
      it(`${language}: ${rule}`, () => expect(lintText(text, language, 't').map((v) => v.rule), text).toContain(rule));
    }
  }
  it('does not take the Kannada word for appointment for the word for danger, and still catches danger', () => {
    expect(lintText('ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ನಾಳೆ ಇದೆ.', 'kn', 't')).toEqual([]);
    expect(lintText('ಇಲ್ಲಿ ಅಪಾಯ ಇದೆ.', 'kn', 't').map((v) => v.rule)).toContain('URGENCY');
  });
  it('catches an empty line', () => expect(lintText('   ', 'en', 't')[0]?.rule).toBe('EMPTY'));
  it('lets plain, neutral wording through', () => expect(lintText('Your records show 7 entries in the last 14 days.', 'en', 't')).toEqual([]));
  it('does not mistake "you have recorded" for a diagnosis', () => expect(lintText('You have recorded enough to compare.', 'en', 't')).toEqual([]));

  it('fails a spoken line that has symbols, abbreviations or is too long', () => {
    expect(lintSpoken('Check your results (e.g. labs).', 'en', 't').map((v) => v.rule)).toContain('SPOKEN');
    expect(lintSpoken('x '.repeat(100), 'en', 't').map((v) => v.rule)).toContain('SPOKEN');
    expect(lintSpoken('Shall we look at them together?', 'en', 't')).toEqual([]);
  });

  it('fails a notification line that names a health thing, in every language', () => {
    expect(lintPointer('Your period is late', 'en', 't').map((v) => v.rule)).toContain('HEALTH_TERM');
    expect(lintPointer('Your migraine report is ready', 'en', 't').map((v) => v.rule)).toContain('HEALTH_TERM');
    expect(lintPointer('आपके माइग्रेन की रिपोर्ट तैयार है', 'hi', 't').map((v) => v.rule)).toContain('HEALTH_TERM');
    expect(lintPointer('మీ గర్భధారణ గురించి', 'te', 't').map((v) => v.rule)).toContain('HEALTH_TERM');
    expect(lintPointer('ನಿಮ್ಮ ಮೈಗ್ರೇನ್ ವರದಿ ಸಿದ್ಧ', 'kn', 't').map((v) => v.rule)).toContain('HEALTH_TERM');
  });
});

describe('the wording is complete and the same in shape in every language', () => {
  it('has all four languages for every kind, with a title, two lines, a why and a spoken line', () => {
    for (const kind of KIND_KEYS) for (const language of LANGUAGES) {
      const w = WORDING[kind][language];
      for (const text of [w.title, w.lines[0], w.lines[1], w.why, w.spoken]) expect(text.trim().length, `${kind}/${language}`).toBeGreaterThan(3);
    }
  });
  it('fills the same placeholders in every language as in English, field by field', () => {
    for (const kind of KIND_KEYS) for (const language of LANGUAGES) {
      const en = WORDING[kind].en;
      const w = WORDING[kind][language];
      expect(placeholders(w.title), `${kind}/${language}/title`).toEqual(placeholders(en.title));
      expect(placeholders(w.lines[0]), `${kind}/${language}/line1`).toEqual(placeholders(en.lines[0]));
      expect(placeholders(w.lines[1]), `${kind}/${language}/line2`).toEqual(placeholders(en.lines[1]));
      expect(placeholders(w.why), `${kind}/${language}/why`).toEqual(placeholders(en.why));
      expect(placeholders(w.spoken), `${kind}/${language}/spoken`).toEqual(placeholders(en.spoken));
    }
  });
  it('is written in the script of its language (not left in English)', () => {
    for (const kind of KIND_KEYS) for (const language of ['hi', 'te', 'kn'] as const) {
      const w = WORDING[kind][language];
      for (const text of [w.title, w.lines[0], w.lines[1], w.why, w.spoken]) expect(text, `${kind}/${language}`).toMatch(SCRIPT[language]);
    }
  });
  it('names a topic in every language for every code, and nothing blank', () => {
    for (const language of LANGUAGES) {
      expect(Object.keys(TOPICS[language]).sort()).toEqual([...TOPIC_CODES].sort());
      for (const code of TOPIC_CODES) expect(TOPICS[language][code].length).toBeGreaterThan(1);
    }
  });
  it('says what an estimate is on every estimate, in every language', () => {
    for (const language of LANGUAGES) {
      const text = [...WORDING.UPCOMING_EXPECTED[language].lines, WORDING.UPCOMING_EXPECTED[language].spoken].join(' ');
      expect(text).toMatch(/estimate|अनुमान|అంచనా|ಅಂದಾಜು/);
    }
  });
  it('says what the records cannot show on the kinds that report a finding', () => {
    for (const kind of ['NOTICE_CHANGE', 'ANALYSIS_READY'] as const) {
      expect(WORDING[kind].en.lines[1]).toMatch(/cannot say why/);
    }
    expect(WORDING.REVIEW_PATTERN.en.why).toContain('not an explanation');
  });
});

describe('rendering', () => {
  const params = { n: 7, days: 14, topic: 'MIGRAINE', date: '2027-03-01' };
  it('fills every placeholder, with the topic word in her language', () => {
    const en = render('NOTICE_CHANGE', 'en', params);
    expect(en.title).toBe('Your migraine records look different lately');
    expect(en.lines[0]).toBe('Over the last 14 days, your migraine entries differ from the period before.');
    expect(en.why).toContain('7 of your own records');
    expect(render('NOTICE_CHANGE', 'hi', params).title).toContain('माइग्रेन');
    expect(render('NOTICE_CHANGE', 'te', params).title).toContain('మైగ్రేన్');
    expect(render('NOTICE_CHANGE', 'kn', params).title).toContain('ಮೈಗ್ರೇನ್');
    expect(en.fallback).toBe(false);
  });
  it('says so when it falls back to English', () => {
    const view = render('NOTICE_CHANGE', 'fr', params);
    expect(view).toMatchObject({ language: 'en', fallback: true });
  });
  it('refuses a missing value, an unknown topic or an unknown placeholder rather than printing a blank', () => {
    expect(() => render('NOTICE_CHANGE', 'en', { n: 7, days: 14 })).toThrowError(/PARAM_MISSING/);
    expect(() => render('NOTICE_CHANGE', 'en', { ...params, topic: 'MY_HEAD_HURTS' })).toThrowError(/TOPIC/);
    expect(() => render('NOTICE_CHANGE', 'en', { ...params, topic: 7 })).toThrowError(CandidateError);
  });
  it('leaves no brace in any rendered line', () => {
    for (const kind of KIND_KEYS) for (const language of LANGUAGES) {
      const v = render(kind, language, params);
      expect(`${v.title}${v.lines.join('')}${v.why}${v.spoken}`, `${kind}/${language}`).not.toMatch(/[{}]/);
    }
  });
});

describe('the notification pointer', () => {
  it('is the same generic words whatever the item is, and names nothing about her health', () => {
    for (const language of LANGUAGES) {
      const one = pointer(language, false);
      const digest = pointer(language, true);
      expect(one.subject).toBe(POINTER[language].subject);
      expect(digest.subject).toBe(POINTER[language].digestSubject);
      for (const text of [one.subject, one.body, digest.subject]) expect(lintPointer(text, language, 'p'), text).toEqual([]);
    }
  });
  it('falls back to English for an unknown language', () => expect(pointer('xx', false).language).toBe('en'));
});
