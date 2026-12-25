/**
 * FEMME-owned vocabularies (M2.3 stage A; DD-022a, ADR-064, HDF-030, HDF-033, REP-026).
 *
 * A vocabulary is a versioned list of plain-language labels. It carries no definition, grade, threshold or advice, and
 * no external code system: each entry that uses a term stores the term's code, display text, the vocabulary key, its
 * version and a mapping status, beside the text she entered, which is never overwritten. An external mapping (DD-022b)
 * is added later in the same slots.
 */
export type TermStatus = 'ACTIVE' | 'DEPRECATED';
export type ReviewStatus = 'NOT_CLINICALLY_REVIEWED';
export type MappingStatus = 'MAPPED' | 'UNMAPPED' | 'LEGACY_UNCHECKED';

export interface VocabularyTerm {
  /** Upper case with underscores; permanent: a term is deprecated, never renamed or deleted. */
  code: string;
  /** How a person reads it. */
  display: string;
  /** Other plain spellings that map to this term when an entry's whole text equals one exactly (ignoring case). */
  synonyms?: readonly string[];
  status: TermStatus;
  /** The vocabulary version in which the term first appeared. */
  since: number;
  /** The vocabulary version that deprecated it, when it is deprecated. */
  deprecatedIn?: number;
}

export interface Vocabulary {
  key: string;
  title: string;
  /** Increases whenever a term is added or deprecated. */
  version: number;
  reviewStatus: ReviewStatus;
  /** Where the terms come from (a traceable, non-clinical source). */
  source: string;
  terms: readonly VocabularyTerm[];
}

export const TERM_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
export const VOCABULARY_KEY = /^[a-z][a-z0-9-]{1,63}$/;

export const term = (code: string, display: string, synonyms: readonly string[] = []): VocabularyTerm => ({
  code, display, ...(synonyms.length ? { synonyms } : {}), status: 'ACTIVE', since: 1,
});
