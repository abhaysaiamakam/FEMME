import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { resolveForm, resolveRoute, resolveDose, resolveReportedDose } from '../../medications/dose-coding.js';
import { codeTerm } from '../../vocabularies/term-coding.js';
import { VOCABULARY_BY_KEY, matchWholeText, searchTerms } from '../../vocabularies/vocabulary-registry.js';
import { Rational } from '../rational.js';
import { spellingRows, splitFeetInches } from '../unit-conversion.js';

/** Tests added after the M2.3 mutation run (stage E): each closes a survivor that showed a real gap. */

/** Runs `body` with a vocabulary's terms or version changed, and always restores it. */
function withVocabulary(key: string, change: (vocabulary: { version: number; terms: unknown }) => void, body: () => void) {
  const vocabulary = VOCABULARY_BY_KEY.get(key) as unknown as { version: number; terms: unknown };
  const saved = { version: vocabulary.version, terms: vocabulary.terms };
  try {
    change(vocabulary);
    body();
  } finally {
    vocabulary.version = saved.version;
    vocabulary.terms = saved.terms;
  }
}

describe('feet and inches', () => {
  it('never reports a negative for a length that rounds to zero', () => {
    expect(splitFeetInches(Rational.parseDecimal('-0.04'), 1)).toEqual({ feet: 0, inches: '0.0', negative: false });
    expect(splitFeetInches(Rational.parseDecimal('-0.06'), 1)).toEqual({ feet: 0, inches: '0.1', negative: true });
    expect(splitFeetInches(Rational.parseDecimal('-12'), 1)).toEqual({ feet: 1, inches: '0.0', negative: true });
  });
});

describe('the spelling tables', () => {
  it('have no spelling that two units claim, so no guard for one is ever needed', () => {
    for (const scoped of [false, true]) expect(spellingRows(scoped).filter((row) => row.code === null)).toEqual([]);
  });
});

describe('vocabulary versions and retired terms', () => {
  it('records the version of the vocabulary the term was read under', () => {
    withVocabulary('symptom', (vocabulary) => { vocabulary.version = 7; }, () => {
      expect(codeTerm('symptom', 'Cramps')).toMatchObject({ termVersion: 7, termMapping: 'MAPPED' });
      expect(codeTerm('symptom', 'x', 'NAUSEA')).toMatchObject({ termVersion: 7 });
    });
    withVocabulary('route', (vocabulary) => { vocabulary.version = 4; }, () => {
      expect(resolveRoute({ routeCode: 'ORAL' })).toMatchObject({ routeVersion: 4 });
    });
    withVocabulary('dosage-form', (vocabulary) => { vocabulary.version = 3; }, () => {
      expect(resolveForm({ formCode: 'TABLET' })).toEqual({ formCode: 'TABLET', formVersion: 3 });
    });
  });

  const retire = (code: string) => (vocabulary: { terms: unknown }) => {
    vocabulary.terms = (vocabulary.terms as Array<{ code: string }>).map((term) => (term.code === code ? { ...term, status: 'DEPRECATED', deprecatedIn: 2 } : term));
  };

  it('does not offer a retired term in a search or for a new route or form', () => {
    withVocabulary('symptom', retire('CRAMPS'), () => {
      expect(searchTerms('symptom', 'cramp').map((term) => term.code)).toEqual([]);
      expect(searchTerms('symptom', undefined, 500).map((term) => term.code)).not.toContain('CRAMPS');
    });
    withVocabulary('route', retire('ORAL'), () => {
      expect(() => resolveRoute({ routeCode: 'ORAL' })).toThrow(BadRequestException);
      expect(() => resolveRoute({ route: 'oral' })).toThrow(BadRequestException);
    });
    withVocabulary('dosage-form', retire('TABLET'), () => {
      expect(() => resolveForm({ formCode: 'TABLET' })).toThrow(BadRequestException);
    });
  });

  it('maps a text that two terms claim to neither', () => {
    withVocabulary('symptom', (vocabulary) => {
      vocabulary.terms = [...(vocabulary.terms as Array<{ code: string; synonyms?: string[] }>), { code: 'CRAMPS_TWIN', display: 'Cramps', status: 'ACTIVE', since: 1 }];
    }, () => {
      expect(matchWholeText('symptom', 'Cramps')).toBeNull();
      expect(codeTerm('symptom', 'Cramps').termMapping).toBe('UNMAPPED');
    });
  });
});

describe('what a refusal says', () => {
  it('names the missing half of a dose and of a reported dose', () => {
    expect(() => resolveDose({ doseAmount: '5' })).toThrow(/needs both doseAmount and doseUnit/);
    expect(() => resolveDose({ dosageUnit: 'mg' })).toThrow(/needs both dosage and dosageUnit/);
    expect(() => resolveReportedDose({ reportedDoseAmount: '5' })).toThrow(/needs both reportedDoseAmount and reportedDoseUnit/);
    expect(() => resolveReportedDose({ reportedDoseUnit: 'mg' })).toThrow(/needs both reportedDoseAmount and reportedDoseUnit/);
  });
});
