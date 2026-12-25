import { LAB_TEST_TERMS, LABORATORY_TEST_VOCABULARY } from '../vocabularies/laboratory-tests.js';
import { VOCABULARY_BY_KEY } from '../vocabularies/vocabulary-registry.js';
import type { CodedTerm, ObservationFlag, SourceRow } from './dataset.types.js';

/**
 * Terms to codes (M11.1 plan D7, CXI-021). A code is given **only** where her entry stores an exact, chosen or mapped
 * reading of a vocabulary that this version of the platform still holds, and the stored code and display agree with that
 * vocabulary. Anything else (`UNMAPPED`, `DECLINED`, `LEGACY_UNCHECKED`, or a stored reading that no longer checks) stays
 * as her wording with a flag, and matches nothing by code. There is no similarity, no partial match and no merging.
 */
export interface NormalisedTerm {
  code: CodedTerm | null;
  flags: ObservationFlag[];
}

const MAX_LABEL = 200;

/** Her own wording, trimmed and cut to the label limit; never anything but the name she gave or the controlled display. */
export function wording(text: unknown, fallback: string): string {
  if (typeof text !== 'string') return fallback;
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return trimmed.length === 0 ? fallback : trimmed.slice(0, MAX_LABEL);
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null);

/** A health entry's term reading (`term*` columns, M2.3): MAPPED gives a code, UNMAPPED and LEGACY_UNCHECKED do not. */
export function readTerm(row: SourceRow): NormalisedTerm {
  const mapping = row.termMapping;
  if (mapping === 'LEGACY_UNCHECKED') return { code: null, flags: ['LEGACY_UNCHECKED_TERM'] };
  if (mapping !== 'MAPPED') return { code: null, flags: ['UNMAPPED_TERM'] };
  const vocabularyKey = str(row.termVocabulary);
  const code = str(row.termCode);
  const vocabulary = vocabularyKey ? VOCABULARY_BY_KEY.get(vocabularyKey) : undefined;
  const term = vocabulary?.terms.find((item) => item.code === code);
  // a stored reading that the vocabulary does not hold is not trusted (the display is the vocabulary's own, so an older stored display never leaks in)
  if (!vocabulary || !term) return { code: null, flags: ['UNMAPPED_TERM'] };
  return { code: { vocabulary: vocabulary.key, code: term.code, display: term.display, version: num(row.termVersion) }, flags: [] };
}

/** A controlled code stored without a mapping column (a fertility indicator, the pain locations): checked against its vocabulary. */
export function readControlledCode(vocabularyKey: string, code: unknown, version: unknown): NormalisedTerm {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  const term = vocabulary?.terms.find((item) => item.code === code);
  if (!vocabulary || !term) return { code: null, flags: ['UNMAPPED_TERM'] };
  return { code: { vocabulary: vocabulary.key, code: term.code, display: term.display, version: num(version) }, flags: [] };
}

/**
 * A laboratory result's reading of its printed name (M5.5): EXACT and CHOSEN give a code and its LOINC code, DECLINED,
 * UNMAPPED and LEGACY_UNCHECKED do not. The stored code and LOINC code must agree with the laboratory
 * vocabulary, so a corrupted row or a name that was never mapped exactly (an ambiguous "T3", "glucose") is never coded.
 */
export function readLaboratoryTerm(row: SourceRow): NormalisedTerm {
  switch (row.testMapping) {
    case 'DECLINED':
      return { code: null, flags: ['DECLINED_TERM'] };
    case 'LEGACY_UNCHECKED':
      return { code: null, flags: ['LEGACY_UNCHECKED_TERM'] };
    case 'EXACT':
    case 'CHOSEN': {
      const term = row.testVocabulary === LABORATORY_TEST_VOCABULARY.key ? LAB_TEST_TERMS.find((item) => item.code === row.testCode) : undefined;
      if (!term || term.loinc !== row.testLoinc) return { code: null, flags: ['UNMAPPED_TERM'] };
      return {
        code: {
          vocabulary: LABORATORY_TEST_VOCABULARY.key, code: term.code, display: term.display, version: num(row.testVersion),
          external: { system: 'LOINC', code: term.loinc }, panel: term.panel,
        },
        flags: [],
      };
    }
    default:
      return { code: null, flags: ['UNMAPPED_TERM'] };
  }
}
