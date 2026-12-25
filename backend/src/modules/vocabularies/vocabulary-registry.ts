import { VOCABULARIES } from './vocabularies.js';
import type { Vocabulary, VocabularyTerm } from './vocabulary.types.js';

export const VOCABULARY_BY_KEY: ReadonlyMap<string, Vocabulary> = new Map(VOCABULARIES.map((vocabulary) => [vocabulary.key, vocabulary]));

export const getVocabulary = (key: string): Vocabulary | undefined => VOCABULARY_BY_KEY.get(key);

/** A term by its code; a deprecated term still resolves (an old entry must keep its meaning). */
export const findTerm = (vocabularyKey: string, code: string): VocabularyTerm | undefined =>
  VOCABULARY_BY_KEY.get(vocabularyKey)?.terms.find((item) => item.code === code);

/** Case, spacing and Unicode form do not distinguish two spellings of the same words; nothing else is ignored. */
export const normaliseTermText = (text: string): string => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The term whose display or synonym equals the **whole** text, ignoring case. Never a partial match, never a guess;
 * a text that two terms claim matches neither. Deprecated terms are not offered for new entries.
 */
export function matchWholeText(vocabularyKey: string, text: unknown): VocabularyTerm | null {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  if (!vocabulary || typeof text !== 'string' || text.length === 0 || text.length > 200) return null;
  const wanted = normaliseTermText(text);
  const matches = vocabulary.terms.filter((item) => item.status === 'ACTIVE' && [item.display, ...(item.synonyms ?? [])].some((spelling) => normaliseTermText(spelling) === wanted));
  return matches.length === 1 ? matches[0] : null;
}

/** Bounded search for the reference endpoint: active terms whose display or synonym contains the query, in a fixed order. */
export function searchTerms(vocabularyKey: string, query: string | undefined, limit = 50): VocabularyTerm[] {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  if (!vocabulary) return [];
  const wanted = query ? normaliseTermText(query.slice(0, 100)) : '';
  const cap = Math.max(1, Math.min(limit, 200));
  return vocabulary.terms
    .filter((item) => item.status === 'ACTIVE' && (wanted === '' || [item.display, ...(item.synonyms ?? [])].some((spelling) => normaliseTermText(spelling).includes(wanted))))
    .slice(0, cap);
}
