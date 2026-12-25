import { BadRequestException } from '@nestjs/common';

import type { MappingStatus } from './vocabulary.types.js';
import { TERM_CODE } from './vocabulary.types.js';
import { VOCABULARY_BY_KEY, matchWholeText } from './vocabulary-registry.js';

/** What is stored beside the text she entered (M2.3, ADR-064): the vocabulary, term, display text, version and mapping status. The text itself is never replaced. */
export interface TermCoding {
  termVocabulary: string | null;
  termCode: string | null;
  termDisplay: string | null;
  termVersion: number | null;
  termMapping: Exclude<MappingStatus, 'LEGACY_UNCHECKED'>;
}

/** The columns a term coding writes; the server derives them, so they are not listed as fields she edited. */
export const TERM_CODING_COLUMNS: readonly string[] = ['termVocabulary', 'termCode', 'termDisplay', 'termVersion', 'termMapping'];

const UNMAPPED: TermCoding = { termVocabulary: null, termCode: null, termDisplay: null, termVersion: null, termMapping: 'UNMAPPED' };

/**
 * Reads an entry's text against a vocabulary. A term she chose (`explicitCode`) must be an active term of that
 * vocabulary (400 otherwise); the text she wrote is kept as it is. Without a chosen term, only an **exact whole-text**
 * match to a term or synonym maps (never a partial match, never a guess); anything else is accepted and flagged
 * UNMAPPED.
 */
export function codeTerm(vocabularyKey: string, text: string, explicitCode?: string | null): TermCoding {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  if (!vocabulary) throw new Error(`Unknown vocabulary ${vocabularyKey}`);

  const chosen = explicitCode === undefined || explicitCode === null ? null : explicitCode;
  const found = chosen !== null
    ? (TERM_CODE.test(chosen) ? vocabulary.terms.find((item) => item.code === chosen && item.status === 'ACTIVE') ?? null : null)
    : matchWholeText(vocabularyKey, text);

  if (chosen !== null && !found) {
    throw new BadRequestException(`"${chosen}" is not a current term of the ${vocabularyKey} vocabulary`);
  }

  return found
    ? { termVocabulary: vocabulary.key, termCode: found.code, termDisplay: found.display, termVersion: vocabulary.version, termMapping: 'MAPPED' }
    : UNMAPPED;
}

/** Several terms she picked from one list: each must be a current term; the list's version is kept with them. */
export function chooseTerms(vocabularyKey: string, codes: readonly string[] | null | undefined): { codes: string[]; version: number | null } {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  if (!vocabulary) throw new Error(`Unknown vocabulary ${vocabularyKey}`);
  const chosen = [...(codes ?? [])];
  for (const code of chosen) {
    if (!vocabulary.terms.some((item) => item.code === code && item.status === 'ACTIVE')) {
      throw new BadRequestException(`"${code}" is not a current term of the ${vocabularyKey} vocabulary`);
    }
  }
  return { codes: chosen, version: chosen.length > 0 ? vocabulary.version : null };
}
