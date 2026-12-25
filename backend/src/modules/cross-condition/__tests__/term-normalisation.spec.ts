import { describe, expect, it } from 'vitest';

import { AMBIGUOUS_LAB_NAMES, LAB_TEST_TERMS } from '../../vocabularies/laboratory-tests.js';
import { readControlledCode, readLaboratoryTerm, readTerm, wording } from '../term-normalisation.js';

describe('terms: a code only from a stored, checked reading', () => {
  const mapped = { termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'HEADACHE', termDisplay: 'Headache', termVersion: 1 };
  it('MAPPED gives the vocabulary code with its own display', () => {
    expect(readTerm(mapped)).toEqual({ code: { vocabulary: 'symptom', code: 'HEADACHE', display: 'Headache', version: 1 }, flags: [] });
  });
  it('an older stored display never leaks in: the vocabulary\'s own display is used', () => {
    expect(readTerm({ ...mapped, termDisplay: 'Head ache (old wording)' }).code?.display).toBe('Headache');
  });
  it('UNMAPPED and LEGACY_UNCHECKED stay as her wording with a flag and no code', () => {
    expect(readTerm({ termMapping: 'UNMAPPED', termCode: 'HEADACHE', termVocabulary: 'symptom' })).toEqual({ code: null, flags: ['UNMAPPED_TERM'] });
    expect(readTerm({ termMapping: 'LEGACY_UNCHECKED', termCode: 'HEADACHE', termVocabulary: 'symptom' })).toEqual({ code: null, flags: ['LEGACY_UNCHECKED_TERM'] });
    expect(readTerm({})).toEqual({ code: null, flags: ['UNMAPPED_TERM'] });
  });
  it('a stored reading the vocabulary does not hold is not trusted', () => {
    expect(readTerm({ ...mapped, termCode: 'NO_SUCH_TERM' }).code).toBeNull();
    expect(readTerm({ ...mapped, termVocabulary: 'no-such-vocabulary' }).code).toBeNull();
    expect(readTerm({ ...mapped, termVocabulary: null }).flags).toEqual(['UNMAPPED_TERM']);
  });
  it('no similarity: a near spelling of a code is not that code', () => {
    expect(readTerm({ ...mapped, termCode: 'HEADACHES' }).code).toBeNull();
    expect(readTerm({ ...mapped, termCode: 'headache' }).code).toBeNull();
  });
  it('a controlled code stored without a mapping column is checked against its vocabulary', () => {
    expect(readControlledCode('fertility-indicator', 'OVULATION_PAIN', 1).code?.display).toBe('Ovulation pain');
    expect(readControlledCode('fertility-indicator', 'MADE_UP', 1)).toEqual({ code: null, flags: ['UNMAPPED_TERM'] });
  });
});

describe('laboratory tests: LOINC only where the reading is exact or chosen', () => {
  const tsh = { testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'TSH', testDisplay: 'TSH (thyroid stimulating hormone)', testVersion: 1, testLoinc: '3016-3' };
  it('EXACT and CHOSEN give the code, its LOINC code and its panel', () => {
    for (const testMapping of ['EXACT', 'CHOSEN']) {
      expect(readLaboratoryTerm({ ...tsh, testMapping })).toEqual({
        code: { vocabulary: 'laboratory-test', code: 'TSH', display: 'TSH (thyroid stimulating hormone)', version: 1, external: { system: 'LOINC', code: '3016-3' }, panel: 'THYROID' },
        flags: [],
      });
    }
  });
  it('DECLINED, UNMAPPED and LEGACY_UNCHECKED are never coded, even if a code is stored', () => {
    expect(readLaboratoryTerm({ ...tsh, testMapping: 'DECLINED' })).toEqual({ code: null, flags: ['DECLINED_TERM'] });
    expect(readLaboratoryTerm({ ...tsh, testMapping: 'UNMAPPED' })).toEqual({ code: null, flags: ['UNMAPPED_TERM'] });
    expect(readLaboratoryTerm({ ...tsh, testMapping: 'LEGACY_UNCHECKED' })).toEqual({ code: null, flags: ['LEGACY_UNCHECKED_TERM'] });
    expect(readLaboratoryTerm({})).toEqual({ code: null, flags: ['UNMAPPED_TERM'] });
  });
  it('a stored code that disagrees with the vocabulary is not coded', () => {
    expect(readLaboratoryTerm({ ...tsh, testLoinc: '9999-9' }).code).toBeNull();
    expect(readLaboratoryTerm({ ...tsh, testCode: 'NOT_A_TEST' }).code).toBeNull();
    expect(readLaboratoryTerm({ ...tsh, testVocabulary: 'symptom' }).code).toBeNull();
    expect(readLaboratoryTerm({ ...tsh, testLoinc: null }).flags).toEqual(['UNMAPPED_TERM']);
  });
  it('every test of the vocabulary codes to its own LOINC code and nothing else', () => {
    for (const term of LAB_TEST_TERMS) {
      const out = readLaboratoryTerm({ testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: term.code, testLoinc: term.loinc, testVersion: 1 });
      expect(out.code?.external).toEqual({ system: 'LOINC', code: term.loinc });
      expect(out.code?.panel).toBe(term.panel);
    }
  });
  it('an ambiguous printed name has no code of its own in the vocabulary (it can only be chosen)', () => {
    const codes = new Set(LAB_TEST_TERMS.map((term) => term.code));
    for (const [name, { candidates }] of Object.entries(AMBIGUOUS_LAB_NAMES)) {
      expect(codes.has(name.toUpperCase().replace(/ /g, '_')), name).toBe(false);
      expect(candidates.length).toBeGreaterThan(0);
    }
  });
});

describe('her own wording', () => {
  it('is trimmed, collapsed and cut to 200 characters; empty or non-text gives the fallback', () => {
    expect(wording('  my   headache \n today ', 'x')).toBe('my headache today');
    expect(wording('a'.repeat(500), 'x')).toHaveLength(200);
    expect(wording('   ', 'Fallback')).toBe('Fallback');
    expect(wording(null, 'Fallback')).toBe('Fallback');
    expect(wording(42, 'Fallback')).toBe('Fallback');
  });
});
