import type { AnswerLanguage } from '../ai-safety/ai-language.js';
import { detectLanguage } from '../ai-safety/ai-language.js';

export interface Speakable {
  text: string;
  language: AnswerLanguage | 'unknown';
}

const SHORT: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmg\b/gi, 'milligrams'],
  [/\bmcg\b|µg/gi, 'micrograms'],
  [/\bml\b/gi, 'millilitres'],
  [/\bkg\b/gi, 'kilograms'],
  [/\bIU\b/g, 'international units'],
  [/%/g, ' percent'],
];

/**
 * An answer as plain words for a phone to read aloud (S1 D5): markup, links, bullets and symbols removed, common units written out in
 * English text. The words are never changed or added to, so a spoken answer says what the checked answer said. The language is read
 * from the text, so the phone can pick a voice for it.
 */
export function toSpeakable(answer: string): Speakable {
  let text = answer
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[`*_#>~|]/g, '')
    .replace(/^\s*[-•·]\s+/gm, '');
  const language = detectLanguage(text).language;
  if (language === 'en' || language === 'unknown') for (const [pattern, spoken] of SHORT) text = text.replace(pattern, spoken);
  text = text.replace(/\s*\n+\s*/g, '. ').replace(/\s{2,}/g, ' ').replace(/\.\s*\./g, '.').trim();
  return { text, language: language === 'other' ? 'unknown' : language };
}
