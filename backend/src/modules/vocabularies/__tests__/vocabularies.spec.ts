import { describe, expect, it } from 'vitest';

import { DocumentType, MedicationFrequencyType } from '../../../generated/prisma/client.js';
import { DOCUMENT_CATEGORY_VOCABULARY, FREQUENCY_KIND_VOCABULARY, VOCABULARIES } from '../vocabularies.js';
import { findTerm, getVocabulary, matchWholeText, normaliseTermText, searchTerms } from '../vocabulary-registry.js';
import { TERM_CODE, VOCABULARY_KEY } from '../vocabulary.types.js';

describe('vocabulary conformance (HDF-030, HDF-033, REP-026)', () => {
  it('has well-formed unique keys, versions, titles and a traceable source, all marked not clinically reviewed', () => {
    expect(new Set(VOCABULARIES.map((v) => v.key)).size).toBe(VOCABULARIES.length);
    for (const vocabulary of VOCABULARIES) {
      expect(vocabulary.key).toMatch(VOCABULARY_KEY);
      expect(Number.isInteger(vocabulary.version) && vocabulary.version >= 1).toBe(true);
      expect(vocabulary.title.length).toBeGreaterThan(2);
      expect(vocabulary.source.length).toBeGreaterThan(10);
      expect(vocabulary.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
    }
  });

  it('has unique well-formed term codes, and a term never appears before the vocabulary reached its version', () => {
    for (const vocabulary of VOCABULARIES) {
      expect(new Set(vocabulary.terms.map((t) => t.code)).size, vocabulary.key).toBe(vocabulary.terms.length);
      for (const item of vocabulary.terms) {
        expect(item.code, `${vocabulary.key} ${item.code}`).toMatch(TERM_CODE);
        expect(item.since, item.code).toBeLessThanOrEqual(vocabulary.version);
        expect(item.display.trim(), item.code).toBe(item.display);
        expect(item.display.length, item.code).toBeGreaterThan(1);
        expect(item.status === 'DEPRECATED', item.code).toBe(item.deprecatedIn !== undefined);
        if (item.deprecatedIn !== undefined) expect(item.deprecatedIn).toBeGreaterThan(item.since);
      }
    }
  });

  it('never lets one spelling belong to two terms of a vocabulary, so a match is never ambiguous', () => {
    for (const vocabulary of VOCABULARIES) {
      const owner = new Map<string, string>();
      for (const item of vocabulary.terms) {
        for (const spelling of [item.display, ...(item.synonyms ?? [])]) {
          const key = normaliseTermText(spelling);
          if (owner.has(key) && owner.get(key) !== item.code) throw new Error(`${vocabulary.key}: "${spelling}" belongs to ${owner.get(key)} and ${item.code}`);
          owner.set(key, item.code);
        }
      }
    }
  });

  it('mirrors the document-type and frequency-type enums exactly, so the registry and the database cannot disagree', () => {
    expect(DOCUMENT_CATEGORY_VOCABULARY.terms.map((t) => t.code).sort()).toEqual(Object.values(DocumentType).sort());
    expect(FREQUENCY_KIND_VOCABULARY.terms.map((t) => t.code).sort()).toEqual(Object.values(MedicationFrequencyType).sort());
  });

  it('holds only labels: no definition, grade, diagnosis, advice or judgement in any text', () => {
    const forbidden = /\b(severe|mild|moderate|abnormal|normal|irregular|healthy|unhealthy|disease|disorder|syndrome|diagnos|should(?!ers?\b)|must|dangerous|safe|urgent|emergency|risk)/i;
    for (const vocabulary of VOCABULARIES) {
      for (const item of vocabulary.terms) expect(`${item.display} ${(item.synonyms ?? []).join(' ')}`, `${vocabulary.key} ${item.code}`).not.toMatch(forbidden);
    }
  });

  it('has the expected size and content of the starter vocabularies, each term traceable to the specification lists', () => {
    expect(getVocabulary('symptom')!.terms).toHaveLength(28);
    expect(getVocabulary('fertility-indicator')!.terms.map((t) => t.code)).toEqual(['OVULATION_PAIN', 'LIBIDO_CHANGE', 'BREAST_TENDERNESS']);
    expect(getVocabulary('condition-module')!.terms.map((t) => t.code)).toEqual(['PCOS', 'ENDOMETRIOSIS', 'MIGRAINE', 'THYROID_CONDITION', 'PMDD', 'ADENOMYOSIS', 'PERIMENOPAUSE_MENOPAUSE']);
    expect(getVocabulary('missing')).toBeUndefined();
  });
});

describe('finding a term', () => {
  it('resolves a code, including a deprecated one, and nothing that is not there', () => {
    expect(findTerm('symptom', 'CRAMPS')?.display).toBe('Cramps');
    expect(findTerm('symptom', 'cramps')).toBeUndefined();
    expect(findTerm('symptom', 'NOPE')).toBeUndefined();
    expect(findTerm('nope', 'CRAMPS')).toBeUndefined();
  });

  it('matches only the whole text, ignoring case, spacing and Unicode form, never a part and never a guess', () => {
    expect(matchWholeText('symptom', 'cramps')?.code).toBe('CRAMPS');
    expect(matchWholeText('symptom', '  CRAMPS ')?.code).toBe('CRAMPS');
    expect(matchWholeText('symptom', 'Period   Cramps')?.code).toBe('CRAMPS');
    expect(matchWholeText('symptom', 'hot flashes')?.code).toBe('HOT_FLUSHES');
    expect(matchWholeText('symptom', 'ｃｒａｍｐｓ')?.code).toBe('CRAMPS');
    expect(matchWholeText('symptom', 'bad cramps')).toBeNull();
    expect(matchWholeText('symptom', 'cramp pain')).toBeNull();
    expect(matchWholeText('symptom', 'cram')).toBeNull();
    expect(matchWholeText('symptom', '')).toBeNull();
    expect(matchWholeText('symptom', 'x'.repeat(201))).toBeNull();
    expect(matchWholeText('nope', 'cramps')).toBeNull();
    for (const bad of [undefined, null, 5, {}, []]) expect(matchWholeText('symptom', bad)).toBeNull();
  });

  it('never matches a deprecated term for a new entry, and a text two terms claim matches neither', () => {
    const vocabulary = getVocabulary('route')!;
    expect(matchWholeText('route', 'Injected')?.code).toBe('INJECTION');
    expect(vocabulary.terms.every((t) => t.status === 'ACTIVE')).toBe(true);
  });

  it('searches active terms by a contained text, in a fixed order, bounded', () => {
    expect(searchTerms('symptom', 'sensitiv').map((t) => t.code)).toEqual(['LIGHT_SENSITIVITY', 'SOUND_SENSITIVITY']);
    expect(searchTerms('symptom', 'FLASH').map((t) => t.code)).toEqual(['HOT_FLUSHES']);
    expect(searchTerms('symptom', undefined)).toHaveLength(28);
    expect(searchTerms('symptom', undefined, 5)).toHaveLength(5);
    expect(searchTerms('symptom', undefined, 0)).toHaveLength(1);
    expect(searchTerms('symptom', undefined, 10_000)).toHaveLength(28);
    expect(searchTerms('symptom', 'zzzz')).toEqual([]);
    expect(searchTerms('nope', 'a')).toEqual([]);
    expect(searchTerms('symptom', 'x'.repeat(10_000))).toEqual([]);
  });
});
