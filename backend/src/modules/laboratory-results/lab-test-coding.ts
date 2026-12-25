import { BadRequestException } from '@nestjs/common';

import { AMBIGUOUS_LAB_NAMES, LAB_TEST_TERMS, LABORATORY_TEST_VOCABULARY, labSpelling, type LabTestTerm } from '../vocabularies/laboratory-tests.js';

/** How a result's printed name relates to the laboratory vocabulary (M5.5, D3 to D5). */
export type LabTestMapping = 'EXACT' | 'CHOSEN' | 'DECLINED' | 'UNMAPPED' | 'LEGACY_UNCHECKED';

/** What is stored beside the printed name, which is never changed. */
export interface LabTestCoding {
  testVocabulary: string | null;
  testCode: string | null;
  testDisplay: string | null;
  testVersion: number | null;
  testLoinc: string | null;
  testMapping: Exclude<LabTestMapping, 'LEGACY_UNCHECKED'>;
  /** Why a name is not mapped: NO_MATCH, TOO_LONG, or what it does not say (free or total, fasting or random, method). */
  testMappingReason: string | null;
}

/** The columns a coding writes; the server derives them, so they are not fields she edited. */
export const LAB_CODING_COLUMNS: readonly string[] = ['testVocabulary', 'testCode', 'testDisplay', 'testVersion', 'testLoinc', 'testMapping', 'testMappingReason'];

const MAX_NAME = 200;

/** Every spelling, to the one term that claims it. A spelling two terms claim is a defect, refused at start. */
export const LAB_SPELLINGS: ReadonlyMap<string, LabTestTerm> = (() => {
  const index = new Map<string, LabTestTerm>();
  for (const term of LAB_TEST_TERMS) {
    if (term.status !== 'ACTIVE') continue;
    for (const spelling of new Set([term.display, ...(term.synonyms ?? [])].map(labSpelling))) {
      const other = index.get(spelling);
      if (other && other.code !== term.code) throw new Error(`Laboratory spelling "${spelling}" is claimed by ${other.code} and ${term.code}`);
      if (AMBIGUOUS_LAB_NAMES[spelling]) throw new Error(`Laboratory spelling "${spelling}" is both a test and ambiguous`);
      index.set(spelling, term);
    }
  }
  return index;
})();

const coded = (term: LabTestTerm, mapping: 'EXACT' | 'CHOSEN'): LabTestCoding => ({
  testVocabulary: LABORATORY_TEST_VOCABULARY.key,
  testCode: term.code,
  testDisplay: term.display,
  testVersion: LABORATORY_TEST_VOCABULARY.version,
  testLoinc: term.loinc,
  testMapping: mapping,
  testMappingReason: null,
});

const none = (mapping: 'UNMAPPED' | 'DECLINED', reason: string | null): LabTestCoding => ({
  testVocabulary: null,
  testCode: null,
  testDisplay: null,
  testVersion: null,
  testLoinc: null,
  testMapping: mapping,
  testMappingReason: reason,
});

/**
 * Reads a printed test name against the vocabulary (D3): only an exact match of its spelling maps; a name that says too
 * little (plain T3) is not mapped and says why; nothing is guessed and the name is never changed.
 */
export function codeLabTest(name: string): LabTestCoding {
  if (name.length > MAX_NAME) return none('UNMAPPED', 'TOO_LONG');
  const spelling = labSpelling(name);
  const ambiguous = AMBIGUOUS_LAB_NAMES[spelling];
  if (ambiguous) return none('UNMAPPED', ambiguous.reason);
  const term = LAB_SPELLINGS.get(spelling);
  return term ? coded(term, 'EXACT') : none('UNMAPPED', 'NO_MATCH');
}

/** The entries she could choose for a name the vocabulary could not map by itself; empty when there is nothing to offer. */
export function candidatesFor(name: string): string[] {
  return [...(AMBIGUOUS_LAB_NAMES[labSpelling(name)]?.candidates ?? [])];
}

/** Her own choice (D4): a current test of the vocabulary, or null to say it is none of them. Refused if not a current test. */
export function chooseLabTest(code: string | null): LabTestCoding {
  if (code === null) return none('DECLINED', null);
  const term = LAB_TEST_TERMS.find((item) => item.code === code && item.status === 'ACTIVE');
  if (!term) throw new BadRequestException(`"${code}" is not a current laboratory test of the vocabulary`);
  return coded(term, 'CHOSEN');
}

/** Whether a stored mapping may be replaced by reading the name again: never her choice (D5). */
export const rereadable = (mapping: LabTestMapping): boolean => mapping !== 'CHOSEN' && mapping !== 'DECLINED';
