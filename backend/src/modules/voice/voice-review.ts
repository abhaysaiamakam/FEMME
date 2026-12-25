import { asciiDigits, detectLanguage, type Detection } from '../ai-safety/ai-language.js';

export type FlagKind = 'NUMBER' | 'DOSE' | 'DATE';
export interface ReviewFlag {
  kind: FlagKind;
  /** The words as heard, so she can check them. */
  text: string;
}

const UNITS = [
  // English
  'mg', 'mcg', 'µg', 'ug', 'ml', 'iu', 'units?', 'tablets?', 'pills?', 'capsules?', 'drops?', 'kg', 'kgs', 'lbs?', 'litres?', 'liters?', 'cups?', 'glasses', 'hours?', 'hrs?', 'mins?', 'minutes?',
  // Hindi
  'एमसीजी', 'एमजी', 'मिलीग्राम', 'माइक्रोग्राम', 'किलो', 'लीटर', 'गोली', 'गोलियां', 'घंटे', 'मिनट',
  // Telugu
  'ఎంసిజి', 'ఎంజి', 'మిల్లీగ్రాములు', 'కిలోలు', 'కిలో', 'లీటర్ల', 'లీటర్', 'మాత్ర', 'మాత్రలు', 'గంటలు', 'నిమిషాలు',
  // Kannada
  'ಎಂಸಿಜಿ', 'ಎಂಜಿ', 'ಮಿಲಿಗ್ರಾಂ', 'ಕಿಲೋ', 'ಲೀಟರ್', 'ಮಾತ್ರೆ', 'ಮಾತ್ರೆಗಳು', 'ಗಂಟೆ', 'ನಿಮಿಷ',
].join('|');
/** The unit words as a pattern (S1c), so that a spoken number before one of them is read even when it is the lone word for one. */
export const UNIT_PATTERN = UNITS;
const LETTER = String.raw`[\p{L}\p{M}]`;
/** A number with a unit, and the word before it, which is often the medicine. (\b does not work for Indian scripts, so letters are tested directly.) */
const DOSE = new RegExp(String.raw`(?:(?<!${LETTER})${LETTER}[\p{L}\p{M}-]{2,}\s+)?(?<![\p{L}\p{M}\d.])\d+(?:\.\d+)?\s*(?:${UNITS})(?!${LETTER})`, 'giu');
const MONTHS = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DATE = new RegExp(String.raw`\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTHS}\b|\b${MONTHS}\s+\d{1,2}(?:st|nd|rd|th)?\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b`, 'giu');
const NUMBER = /\d+(?:\.\d+)?/g;

/**
 * What in a transcript she should look at twice before it is used (S1 D8): a spoken number, a dose with its unit (and the word before
 * it, which is often the medicine), a date. A wrong "15" for "50" is a wrong record, so these are named back to her, never fixed.
 * Digits of Devanagari, Telugu and Kannada count the same as ASCII digits.
 */
export function reviewFlags(transcript: string): ReviewFlag[] {
  const text = asciiDigits(transcript);
  const flags: ReviewFlag[] = [];
  const seen = new Set<string>();
  const add = (kind: FlagKind, found: string) => {
    const clean = found.trim();
    if (clean === '' || seen.has(`${kind}|${clean.toLowerCase()}`)) return;
    seen.add(`${kind}|${clean.toLowerCase()}`);
    flags.push({ kind, text: clean });
  };
  for (const match of text.matchAll(DOSE)) add('DOSE', match[0]);
  for (const match of text.matchAll(DATE)) add('DATE', match[0]);
  for (const match of text.matchAll(NUMBER)) {
    if (!flags.some((flag) => flag.text.includes(match[0]))) add('NUMBER', match[0]);
  }
  return flags.slice(0, 12);
}

/** Below this the engine itself was unsure, and she is asked to say it again. */
export const LOW_CONFIDENCE = 0.5;

export type RepeatReason = 'NOTHING_HEARD' | 'LOW_CONFIDENCE' | 'NOT_A_SUPPORTED_LANGUAGE';

/** Whether what was heard can be shown as a transcript, or she should be asked to say it again. */
export function needsRepeat(transcript: string, confidence: number | null, detection: Detection): RepeatReason | null {
  if (transcript.replace(/[\s\p{P}]/gu, '') === '') return 'NOTHING_HEARD';
  if (detection.language === 'other') return 'NOT_A_SUPPORTED_LANGUAGE';
  if (confidence !== null && confidence < LOW_CONFIDENCE) return 'LOW_CONFIDENCE';
  return null;
}

export { detectLanguage };
