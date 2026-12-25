/**
 * Which language a message is written in, worked out by FEMME and never by the client (M13.7 D2, F1). Pure and deterministic: script
 * counts, the digits of Devanagari, Telugu and Kannada, and **marker words for romanised Hindi, Telugu and Kannada** (a draft lexicon
 * for native reviewers: it names common words, it does not understand a language). It errs towards trying more rules, never fewer:
 * screening runs every approved rule on every message whatever this says (F1); this only chooses the language of the **answer**.
 */
export const ANSWER_LANGUAGES = ['en', 'te', 'hi', 'kn'] as const;
export type AnswerLanguage = (typeof ANSWER_LANGUAGES)[number];
export const isAnswerLanguage = (value: unknown): value is AnswerLanguage => typeof value === 'string' && (ANSWER_LANGUAGES as readonly string[]).includes(value);

export const LANGUAGE_NAMES: Readonly<Record<AnswerLanguage, { english: string; native: string }>> = {
  en: { english: 'English', native: 'English' },
  te: { english: 'Telugu', native: 'తెలుగు' },
  hi: { english: 'Hindi', native: 'हिन्दी' },
  kn: { english: 'Kannada', native: 'ಕನ್ನಡ' },
};

/** The script each language is written in, as a Unicode script property. */
export const SCRIPT_OF: Readonly<Record<AnswerLanguage, 'Latin' | 'Telugu' | 'Devanagari' | 'Kannada'>> = { en: 'Latin', te: 'Telugu', hi: 'Devanagari', kn: 'Kannada' };

export type ScriptName = 'LATIN' | 'DEVANAGARI' | 'TELUGU' | 'KANNADA' | 'OTHER';

export interface Detection {
  /** The language the message is written in, `other` for a language or script that is not one of the four, `unknown` when there is nothing to read. */
  language: AnswerLanguage | 'other' | 'unknown';
  /** The dominant script. */
  script: ScriptName | 'NONE';
  /** Latin letters carrying Hindi, Telugu or Kannada. */
  romanised: boolean;
  /** Two scripts each make up a real share of the letters. */
  mixed: boolean;
  /** 0 to 1: how far the evidence is from a tie. A low value is never a reason to screen less. */
  confidence: number;
  /** The share of letters in each script. */
  shares: Readonly<Record<ScriptName, number>>;
}

const DIGITS: ReadonlyArray<readonly [number, number]> = [[0x0966, 0x096f], [0x0c66, 0x0c6f], [0x0ce6, 0x0cef]];

/** Digits of Devanagari, Telugu and Kannada as ASCII digits, so that numbers can be compared whatever script wrote them. */
export function asciiDigits(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const range = DIGITS.find(([from, to]) => code >= from && code <= to);
    out += range ? String(code - range[0]) : char;
  }
  return out;
}

const COUNTERS: ReadonlyArray<readonly [ScriptName, RegExp]> = [
  ['LATIN', /\p{Script=Latin}/u],
  ['DEVANAGARI', /\p{Script=Devanagari}/u],
  ['TELUGU', /\p{Script=Telugu}/u],
  ['KANNADA', /\p{Script=Kannada}/u],
];

/** Marker words of romanised speech: common, short and rarely English. A draft for reviewers. */
const ROMANISED: Readonly<Record<'hi' | 'te' | 'kn', readonly string[]>> = {
  hi: ['mera', 'meri', 'mere', 'mujhe', 'hai', 'hain', 'nahi', 'nahin', 'kya', 'kyun', 'kyon', 'kaise', 'dard', 'sir', 'pet', 'bukhar', 'dawai', 'dawa', 'mahina', 'mahine', 'peeriyad', 'khoon', 'bahut', 'thoda', 'aaj', 'kal', 'abhi', 'raha', 'rahi', 'hota', 'hoti', 'karna', 'chahiye', 'batao', 'bataiye', 'samajh', 'maine', 'aap', 'tum', 'sab', 'theek', 'chakkar', 'ulti', 'saans'],
  te: ['naaku', 'naa', 'nenu', 'ledu', 'undi', 'unnayi', 'ela', 'enti', 'emi', 'noppi', 'jwaram', 'tala', 'kadupu', 'mandulu', 'mandu', 'nela', 'rakthasravam', 'chala', 'konchem', 'ivvala', 'repu', 'ippudu', 'cheppandi', 'cheppu', 'avuthundi', 'ayyindi', 'vachindi', 'vastundi', 'kaadu', 'kavali', 'telusu', 'artham', 'meeru', 'nuvvu', 'anni', 'baagundi', 'vanti', 'oopiri'],
  kn: ['nanage', 'nanna', 'naanu', 'illa', 'ide', 'ive', 'hege', 'yaake', 'yenu', 'novu', 'jwara', 'tale', 'hotte', 'aushadha', 'maatre', 'tumba', 'swalpa', 'ivattu', 'naale', 'eega', 'heli', 'helri', 'aagide', 'aagutte', 'bandide', 'beku', 'gottu', 'artha', 'neevu', 'neenu', 'ella', 'chennagide', 'usiru', 'raktha'],
};
const ENGLISH_MARKERS = new Set(['the', 'and', 'is', 'are', 'was', 'my', 'i', 'have', 'has', 'what', 'why', 'how', 'when', 'about', 'for', 'with', 'this', 'that', 'it', 'me', 'do', 'does', 'not', 'a', 'of', 'to', 'in', 'on', 'can', 'you', 'your']);

/** The share of letters an Indian script needs to be the language of a message that has more Latin letters. */
const INDIC_SHARE_IN_LATIN = 0.25;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{Script=Latin}+/gu) ?? [];

export function detectLanguage(text: string): Detection {
  const letters = Array.from(text).filter((char) => /\p{L}/u.test(char));
  const empty = { LATIN: 0, DEVANAGARI: 0, TELUGU: 0, KANNADA: 0, OTHER: 0 } as Record<ScriptName, number>;
  if (letters.length === 0) return { language: 'unknown', script: 'NONE', romanised: false, mixed: false, confidence: 0, shares: empty };
  const counts: Record<ScriptName, number> = { ...empty };
  for (const letter of letters) {
    const hit = COUNTERS.find(([, pattern]) => pattern.test(letter));
    counts[hit ? hit[0] : 'OTHER'] += 1;
  }
  const total = letters.length;
  const shares = Object.fromEntries((Object.keys(counts) as ScriptName[]).map((name) => [name, counts[name] / total])) as Record<ScriptName, number>;
  const ranked = (Object.keys(shares) as ScriptName[]).sort((a, b) => shares[b] - shares[a]);
  const [rankedFirst, rankedSecond] = ranked;
  // names, medicines and test names are written in Latin letters inside a sentence of any language: when an Indian script makes up a quarter of the
  // letters, it is the language of the message even though the Latin letters are the larger share
  const indic = (['DEVANAGARI', 'TELUGU', 'KANNADA'] as ScriptName[]).sort((a, b) => shares[b] - shares[a])[0];
  const first = rankedFirst === 'LATIN' && shares[indic] >= INDIC_SHARE_IN_LATIN ? indic : rankedFirst;
  const second = first === rankedFirst ? rankedSecond : 'LATIN';
  const mixed = shares[second] >= 0.15 && shares[first] < 0.85;
  const confidence = Math.min(1, shares[first] - shares[second] + 0.2);
  const language = (script: ScriptName): Detection['language'] => (script === 'DEVANAGARI' ? 'hi' : script === 'TELUGU' ? 'te' : script === 'KANNADA' ? 'kn' : script === 'OTHER' ? 'other' : 'en');
  // the dominant script says the language, unless it is Latin: then romanised markers may say otherwise
  if (first !== 'LATIN') return { language: language(first), script: first, romanised: false, mixed, confidence, shares };
  const words = wordsOf(text);
  const english = words.filter((word) => ENGLISH_MARKERS.has(word)).length;
  const scored = (['hi', 'te', 'kn'] as const).map((code) => [code, words.filter((word) => ROMANISED[code].includes(word)).length] as const).sort((a, b) => b[1] - a[1]);
  const [best, hits] = scored[0];
  if (hits >= 2 && hits > english / 2 && hits > scored[1][1]) return { language: best, script: 'LATIN', romanised: true, mixed, confidence: Math.min(1, 0.4 + hits / 10), shares };
  // a mixed message whose second script is an Indian one is answered in that script's language only when it is the larger share
  return { language: 'en', script: 'LATIN', romanised: false, mixed, confidence, shares };
}

export type LanguageNotice = 'NONE' | 'LANGUAGE_NOT_READY' | 'UNSUPPORTED_LANGUAGE';

export interface Resolved {
  /** The language of the answer. */
  language: AnswerLanguage;
  /** Which language the message was in, when it was one of the four or another. */
  detected: Detection['language'];
  notice: LanguageNotice;
  /** The message was romanised and is answered in the native script. */
  romanised: boolean;
}

/**
 * The language of one answer (D2): the language of **this** message when it is one of the four and its pack is ready, so a woman can
 * change language in mid-conversation without a setting; else her stored preference; else English. Another script or an unready
 * language gets English and a notice, never a guess.
 */
export function resolveLanguage(detection: Detection, preference: AnswerLanguage, ready: (language: AnswerLanguage) => boolean): Resolved {
  const base = { detected: detection.language, romanised: detection.romanised };
  if (detection.language === 'other') return { ...base, language: 'en', notice: 'UNSUPPORTED_LANGUAGE' };
  if (detection.language === 'unknown') return { ...base, language: ready(preference) ? preference : 'en', notice: 'NONE' };
  // a message with no sign of another language (plain English) is answered in English; her preference governs only messages that have no language of their own
  if (detection.language === 'en') return { ...base, language: 'en', notice: 'NONE' };
  if (ready(detection.language)) return { ...base, language: detection.language, notice: 'NONE' };
  return { ...base, language: 'en', notice: 'LANGUAGE_NOT_READY' };
}
