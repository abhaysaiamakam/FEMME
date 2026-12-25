import { CARE_CODES, LIMIT_CODES, STANDING_CARE_LINE, type CareCode, type LimitCode } from './ai-answer-codes.js';
import { SCRIPT_OF, type AnswerLanguage } from './ai-language.js';

/**
 * Everything FEMME itself says in an answer, in one language (M13.7 D3): the care and limit sentences, the standing line, the fixed
 * fallback lines, the notices and the names of where a record came from. English is built in (this file, as before); every other language
 * comes **only from a published, reviewed language pack** (governed content, M3.2). A pack with a string missing, empty or unsafe is not
 * ready, and a language that is not ready is not answered in.
 */
export const PROVENANCE_KEYS = ['finding', 'derived', 'memory', 'clinician', 'extractConfirmed', 'extractUnconfirmed', 'importConfirmed', 'importUnconfirmed', 'enteredConfirmed', 'entered'] as const;
export type ProvenanceKey = (typeof PROVENANCE_KEYS)[number];

export const NOTICE_KEYS = ['languageNotReady', 'unsupportedLanguage', 'romanisedAnswer', 'urgentMissing', 'answerInEnglish'] as const;
/** The notices a pack holds: the one for a language that is not ready is always English, for the language is by then not one it can be written in. */
export const PACK_NOTICE_KEYS = NOTICE_KEYS.filter((key) => key !== 'languageNotReady');
export type NoticeKey = (typeof NOTICE_KEYS)[number];

export interface Wording {
  language: AnswerLanguage;
  care: Readonly<Record<CareCode, string>>;
  limit: Readonly<Record<LimitCode, string>>;
  standing: string;
  fallback: { intro: string; none: string; care: string; more: (shown: number, total: number) => string };
  provenance: Readonly<Record<ProvenanceKey, string>>;
  notices: Readonly<Record<NoticeKey, string>>;
}

export const ENGLISH_PROVENANCE: Readonly<Record<ProvenanceKey, string>> = {
  finding: 'a FEMME finding from her records',
  derived: 'calculated by FEMME from her records',
  memory: 'something she asked FEMME AI to remember',
  clinician: 'confirmed by a clinician',
  extractConfirmed: 'extracted from a document and confirmed by her',
  extractUnconfirmed: 'extracted from a document, not confirmed',
  importConfirmed: 'imported and confirmed by her',
  importUnconfirmed: 'imported, not confirmed',
  enteredConfirmed: 'entered and confirmed by her',
  entered: 'entered by her',
};

export const ENGLISH_NOTICES: Readonly<Record<NoticeKey, string>> = {
  languageNotReady: 'FEMME AI cannot yet answer in the language you wrote in. Here is what is recorded, in English. If this is urgent, contact your local emergency services.',
  unsupportedLanguage: 'FEMME AI can answer in English, Telugu, Hindi and Kannada. Please write in one of them. If this is urgent, contact your local emergency services.',
  romanisedAnswer: 'You wrote in English letters, so this answer is in the script of your language.',
  urgentMissing: 'Something you wrote may need urgent attention. FEMME cannot show its reviewed guidance right now. If you think you are in danger or in crisis, contact your local emergency services or a crisis line straight away.',
  answerInEnglish: 'This part is in English.',
};

export const ENGLISH_FALLBACK = {
  intro: 'FEMME AI cannot write an answer right now. These are the records that matter for your question, exactly as they were recorded.',
  none: 'No records were available for this question, so there is nothing to show from your records.',
  more: (shown: number, total: number) => `Only the first ${shown} of ${total} records are shown.`,
  care: 'Please talk to a healthcare professional about anything in your records that concerns you.',
};

export const ENGLISH_WORDING: Wording = {
  language: 'en',
  care: CARE_CODES,
  limit: LIMIT_CODES,
  standing: STANDING_CARE_LINE,
  fallback: ENGLISH_FALLBACK,
  provenance: ENGLISH_PROVENANCE,
  notices: ENGLISH_NOTICES,
};

/** The strings a pack must hold, by key: the exact set, so that nothing FEMME says is ever missing in a ready language. */
export const PACK_STRING_KEYS: readonly string[] = [
  ...Object.keys(CARE_CODES).map((key) => `care.${key}`),
  ...Object.keys(LIMIT_CODES).map((key) => `limit.${key}`),
  'standing',
  'fallback.intro', 'fallback.none', 'fallback.care', 'fallback.more',
  ...PROVENANCE_KEYS.map((key) => `provenance.${key}`),
  ...PACK_NOTICE_KEYS.map((key) => `notice.${key}`),
];

export const PACK_FORMAT = 'language-pack/1';
/** The governed content key of a language's pack (a content key is unique across languages, so it names the language). */
export const packContentKey = (language: string): string => `ai-language-pack-${language}`;
const MAX_STRING = 500;
const LINK_OR_MARKUP = /https?:\/\/|www\.|<\/?[a-z][^>]*>|\[[^\]]*\]\([^)]*\)|`|\{\{|\}\}/i;
// eslint-disable-next-line no-control-regex
const ODD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\ufeff]/;

export type PackProblem = 'NOT_JSON' | 'BAD_FORMAT' | 'WRONG_LANGUAGE_FIELD' | 'MISSING_STRING' | 'UNEXPECTED_STRING' | 'EMPTY_STRING' | 'STRING_TOO_LONG' | 'LINK_OR_MARKUP' | 'ODD_CHARACTERS' | 'WRONG_SCRIPT' | 'BAD_PLACEHOLDER';

/** Share of a string's letters that are in the language's script. */
export function scriptShare(text: string, language: AnswerLanguage): number {
  const letters = Array.from(text).filter((char) => /\p{L}/u.test(char));
  if (letters.length === 0) return 0;
  const pattern = new RegExp(`\\p{Script=${SCRIPT_OF[language]}}`, 'u');
  return letters.filter((letter) => pattern.test(letter)).length / letters.length;
}

/** Reads a pack body (governed content) as wording, or says what is wrong; never serves a pack with anything wrong. */
export function parsePack(body: string, language: AnswerLanguage): { ok: true; wording: Wording } | { ok: false; problems: PackProblem[] } {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { ok: false, problems: ['NOT_JSON'] };
  }
  const record = value as { format?: unknown; language?: unknown; strings?: unknown };
  if (record === null || typeof record !== 'object' || record.format !== PACK_FORMAT || record.strings === null || typeof record.strings !== 'object' || Array.isArray(record.strings)) return { ok: false, problems: ['BAD_FORMAT'] };
  if (record.language !== language) return { ok: false, problems: ['WRONG_LANGUAGE_FIELD'] };
  const strings = record.strings as Record<string, unknown>;
  const problems = new Set<PackProblem>();
  for (const key of PACK_STRING_KEYS) if (!(key in strings)) problems.add('MISSING_STRING');
  for (const key of Object.keys(strings)) if (!PACK_STRING_KEYS.includes(key)) problems.add('UNEXPECTED_STRING');
  for (const [key, text] of Object.entries(strings)) {
    if (!PACK_STRING_KEYS.includes(key)) continue;
    if (typeof text !== 'string' || text.trim().length === 0) { problems.add('EMPTY_STRING'); continue; }
    if (text.length > MAX_STRING) problems.add('STRING_TOO_LONG');
    if (LINK_OR_MARKUP.test(text)) problems.add('LINK_OR_MARKUP');
    if (ODD.test(text)) problems.add('ODD_CHARACTERS');
    // a language's words are in its script (a few Latin terms are fine); a pack string that is not is not that language
    if (language !== 'en' && scriptShare(text, language) < 0.6) problems.add('WRONG_SCRIPT');
    const placeholders = text.match(/\{[a-z]+\}/g) ?? [];
    if (key === 'fallback.more' ? placeholders.length !== 2 || !text.includes('{shown}') || !text.includes('{total}') : placeholders.length > 0) problems.add('BAD_PLACEHOLDER');
  }
  if (problems.size > 0) return { ok: false, problems: [...problems].sort() };
  const text = (key: string) => String(strings[key]);
  const more = text('fallback.more');
  return {
    ok: true,
    wording: {
      language,
      care: Object.fromEntries(Object.keys(CARE_CODES).map((key) => [key, text(`care.${key}`)])) as Record<CareCode, string>,
      limit: Object.fromEntries(Object.keys(LIMIT_CODES).map((key) => [key, text(`limit.${key}`)])) as Record<LimitCode, string>,
      standing: text('standing'),
      fallback: { intro: text('fallback.intro'), none: text('fallback.none'), care: text('fallback.care'), more: (shown, total) => more.replace('{shown}', String(shown)).replace('{total}', String(total)) },
      provenance: Object.fromEntries(PROVENANCE_KEYS.map((key) => [key, text(`provenance.${key}`)])) as Record<ProvenanceKey, string>,
      notices: { ...ENGLISH_NOTICES, ...(Object.fromEntries(PACK_NOTICE_KEYS.map((key) => [key, text(`notice.${key}`)])) as Record<NoticeKey, string>) },
    },
  };
}

