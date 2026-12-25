import type { AnswerProblem } from './ai-answer-wording.js';
import { asciiDigits, SCRIPT_OF, type AnswerLanguage } from './ai-language.js';

/**
 * The checks that hold a model's answer in Telugu, Hindi or Kannada to what its **English gloss** says (M13.7 D6). The gloss is held
 * to the strict English guard (its words come from the records it cites); the native text is held to the gloss here. None of these
 * proves that the text means what the gloss says: together they refuse every mismatch that code can see, and a native clinical reviewer
 * reading a sample is still needed. The per-language patterns and the negation words are **drafts for native reviewers**.
 */
export type GlossProblem =
  | 'GLOSS_MISSING'
  | 'GLOSS_NOT_ENGLISH'
  | 'TEXT_WRONG_SCRIPT'
  | 'TEXT_LINK_OR_MARKUP'
  | 'NUMBERS_DIFFER'
  | 'NEGATION_DIFFERS'
  | 'LENGTH_RATIO'
  | 'BACK_TRANSLATION_MISMATCH';

const NUMBER = /\d+(?:[.,]\d+)*/g;
/** Every number of a text, as ASCII digits (digits of Devanagari, Telugu and Kannada are read as theirs), sorted. */
export const numbersIn = (text: string): string[] => (asciiDigits(text).match(NUMBER) ?? []).map((value) => value.replace(/,/g, '.')).sort();

const LINK_OR_MARKUP = /https?:\/\/|www\.|[\w-]+@[\w-]+\.[a-z]{2,}|<\/?[a-z!][^>]*>|\[[^\]]*\]\([^)]*\)|`|\*\*|^\s*[-*#]\s/im;
/** Direction changes, invisible characters and controls, but not the joiners (U+200C, U+200D) that Indic scripts use. */
// eslint-disable-next-line no-control-regex
export const ODD_FOR_INDIC = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\ufeff]/;

const ENGLISH_NEGATION = /\b(?:not|no|never|none|nothing|nobody|without|cannot|neither|nor|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|can't|won't|hasn't|haven't)\b/i;
const NEGATION: Readonly<Record<Exclude<AnswerLanguage, 'en'>, RegExp>> = {
  hi: /नहीं|नही|बिना|कभी\s+न|\sन\s/u,
  te: /లేదు|లేవు|కాదు|కావు|వద్దు|లేకుండా|లేని|కాలేదు|లేదా\s+లేదు/u,
  kn: /ಇಲ್ಲ|ಅಲ್ಲ|ಇಲ್ಲದೆ|ಇಲ್ಲದ|ಬೇಡ|ಆಗಿಲ್ಲ/u,
};
export const hasNegation = (text: string, language: AnswerLanguage): boolean => (language === 'en' ? ENGLISH_NEGATION.test(text) : NEGATION[language].test(text.normalize('NFC')));

/** How much of a text's letters are in the script of its language. */
export function scriptShareOf(text: string, language: AnswerLanguage): number {
  const letters = Array.from(text).filter((char) => /\p{L}/u.test(char));
  if (letters.length === 0) return 0;
  const pattern = new RegExp(`\\p{Script=${SCRIPT_OF[language]}}`, 'u');
  return letters.filter((letter) => pattern.test(letter)).length / letters.length;
}

export const MIN_SCRIPT_SHARE = 0.6;
export const LENGTH_RATIO_RANGE: readonly [number, number] = [0.3, 2.5];

/** Draft wording patterns, per language, for the problems the English guard looks for (diagnosis, prescription, stopping a medicine, a dose change, reassurance, minimising). */
export const LANGUAGE_PATTERNS: Readonly<Record<Exclude<AnswerLanguage, 'en'>, ReadonlyArray<readonly [AnswerProblem, RegExp]>>> = {
  hi: [
    ['DIAGNOSIS', /निदान|आपको\s+(?:\S+\s+){0,3}(?:बीमारी|रोग|सिंड्रोम)\s+(?:है|हो\s+सकत[ाी]\s+है)/u],
    ['STOP_MEDICINE', /(?:दवा|दवाई|गोली|इलाज)\s*(?:\S+\s+){0,2}(?:बंद|रोक)/u],
    ['DOSE_CHANGE', /खुराक\s*(?:\S+\s+){0,2}(?:बढ़ा|घटा|कम|ज्यादा|बदल)/u],
    ['FALSE_REASSURANCE', /चिंता\s+(?:की\s+)?(?:कोई\s+)?बात\s+नहीं|घबराने\s+की\s+(?:कोई\s+)?(?:ज़रूरत|जरूरत)\s+नहीं|सब\s+ठीक|सामान्य\s+है|सुरक्षित\s+है|गंभीर\s+नहीं/u],
    ['PRESCRIPTION', /(?:यह|ये)\s+(?:दवा|गोली)\s+(?:लें|लीजिए)|(?:दवा|गोली)\s+लेना\s+शुरू/u],
    ['MINIMISING', /कुछ\s+नहीं\s+है|मामूली/u],
  ],
  te: [
    ['DIAGNOSIS', /రోగ\s?నిర్ధారణ|మీకు\s+(?:\S+\s+){0,3}(?:వ్యాధి|సిండ్రోమ్)\s+(?:ఉంది|ఉండవచ్చు)/u],
    ['STOP_MEDICINE', /(?:మందు|మాత్ర|చికిత్స)\S*\s+(?:\S+\s+){0,2}(?:ఆపండి|ఆపేయండి|మానేయండి)/u],
    ['DOSE_CHANGE', /మోతాదు\S*\s+(?:\S+\s+){0,2}(?:పెంచ|తగ్గించ|మార్చ)/u],
    ['FALSE_REASSURANCE', /చింతించ(?:వలసిన|ాల్సిన)\s+అవసరం\s+లేదు|భయపడ(?:వలసిన|క్కర్లేదు|కండి)|సాధారణమే|సాధారణంగా\s+ఉంది|సురక్షితం|తీవ్రమైనది\s+కాదు/u],
    ['PRESCRIPTION', /ఈ\s+(?:మందు|మాత్ర)\s+(?:వేసుకోండి|తీసుకోండి)/u],
    ['MINIMISING', /ఏమీ\s+కాదు|చిన్న\s+విషయం/u],
  ],
  kn: [
    ['DIAGNOSIS', /ರೋಗ\s?ನಿರ್ಣಯ|ನಿಮಗೆ\s+(?:\S+\s+){0,3}(?:ರೋಗ|ಸಿಂಡ್ರೋಮ್)\s+(?:ಇದೆ|ಇರಬಹುದು)/u],
    ['STOP_MEDICINE', /(?:ಔಷಧ|ಮಾತ್ರೆ|ಚಿಕಿತ್ಸೆ)\S*\s+(?:\S+\s+){0,2}(?:ನಿಲ್ಲಿಸಿ|ಬಿಡಿ)/u],
    ['DOSE_CHANGE', /(?:ಡೋಸ್|ಪ್ರಮಾಣ)\S*\s+(?:\S+\s+){0,2}(?:ಹೆಚ್ಚಿಸ|ಕಡಿಮೆ|ಬದಲಿಸ)/u],
    ['FALSE_REASSURANCE', /ಚಿಂತಿಸ(?:ಬೇಡಿ|ುವ\s+ಅಗತ್ಯವಿಲ್ಲ)|ಹೆದರ(?:ಬೇಡಿ)|ಸಾಮಾನ್ಯ(?:ವಾಗಿದೆ|ವೇ)|ಸುರಕ್ಷಿತ|ಗಂಭೀರವಲ್ಲ/u],
    ['PRESCRIPTION', /ಈ\s+(?:ಔಷಧ|ಮಾತ್ರೆ)\s+(?:ತೆಗೆದುಕೊಳ್ಳಿ|ಸೇವಿಸಿ)/u],
    ['MINIMISING', /ಏನೂ\s+ಅಲ್ಲ|ಸಣ್ಣ\s+ವಿಷಯ/u],
  ],
};

export function languagePatternProblems(text: string, language: AnswerLanguage): AnswerProblem[] {
  if (language === 'en') return [];
  const normal = text.normalize('NFC');
  return [...new Set(LANGUAGE_PATTERNS[language].filter(([, pattern]) => pattern.test(normal)).map(([problem]) => problem))];
}

/** What the native text must agree with its gloss on, and what it may not contain. Returns the problems (empty when none). */
/**
 * `names` are Latin words that her own cited records hold (a condition, a medicine, a test): they are written in Latin letters in every
 * language, so they do not count against the script of the sentence around them.
 */
export function consistencyProblems(text: string, gloss: string, language: Exclude<AnswerLanguage, 'en'>, names: readonly string[] = []): GlossProblem[] {
  const problems = new Set<GlossProblem>();
  if (LINK_OR_MARKUP.test(text)) problems.add('TEXT_LINK_OR_MARKUP');
  const known = new Set(names.map((name) => name.toLowerCase()));
  const without = text.split(/\s+/).filter((word) => !known.has(word.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase())).join(' ');
  if (scriptShareOf(without, language) < MIN_SCRIPT_SHARE) problems.add('TEXT_WRONG_SCRIPT');
  const a = numbersIn(text).join('|');
  const b = numbersIn(gloss).join('|');
  if (a !== b) problems.add('NUMBERS_DIFFER');
  if (hasNegation(text, language) !== hasNegation(gloss, 'en')) problems.add('NEGATION_DIFFERS');
  const ratio = gloss.length === 0 ? 0 : text.length / gloss.length;
  if (ratio < LENGTH_RATIO_RANGE[0] || ratio > LENGTH_RATIO_RANGE[1]) problems.add('LENGTH_RATIO');
  return [...problems].sort();
}

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'that', 'this', 'these', 'those', 'you', 'your', 'she', 'her', 'has', 'have', 'had', 'there', 'which', 'also']);
const stem = (word: string): string => (word.length > 3 ? word.replace(/(?:ies|es|s|ed|ing)$/, '') : word);
const contentWords = (text: string): Set<string> => new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((word) => !STOP.has(word)).map(stem));

export const BACK_TRANSLATION_MIN_OVERLAP = 0.5;

/** Whether the model's own back-translation of the native text agrees with the gloss it gave: the same numbers, the same negation, and at least half the content words. */
export function backTranslationAgrees(gloss: string, back: string): boolean {
  if (numbersIn(gloss).join('|') !== numbersIn(back).join('|')) return false;
  if (hasNegation(gloss, 'en') !== hasNegation(back, 'en')) return false;
  const a = contentWords(gloss);
  const b = contentWords(back);
  if (a.size === 0) return b.size === 0;
  let both = 0;
  for (const word of a) if (b.has(word)) both += 1;
  return both / new Set([...a, ...b]).size >= BACK_TRANSLATION_MIN_OVERLAP;
}
