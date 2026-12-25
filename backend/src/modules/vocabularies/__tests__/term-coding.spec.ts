import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { codeTerm } from '../term-coding.js';
import { VOCABULARY_BY_KEY, normaliseTermText } from '../vocabulary-registry.js';

const ROOT = join(import.meta.dirname, '../../../..');
const MIGRATION = readFileSync(join(ROOT, 'prisma/migrations/20261207110000_term_coding/migration.sql'), 'utf8');

describe('term coding (M2.3 stage C)', () => {
  it('maps an exact whole-text match to a term or synonym, ignoring case, spacing and Unicode form', () => {
    expect(codeTerm('symptom', 'Cramps')).toEqual({ termVocabulary: 'symptom', termCode: 'CRAMPS', termDisplay: 'Cramps', termVersion: 2, termMapping: 'MAPPED' });
    expect(codeTerm('symptom', '  PERIOD   cramps ')).toMatchObject({ termCode: 'CRAMPS', termMapping: 'MAPPED' });
    expect(codeTerm('symptom', 'Hot flashes')).toMatchObject({ termCode: 'HOT_FLUSHES' });
    expect(codeTerm('condition-module', 'pcos')).toMatchObject({ termCode: 'PCOS', termVocabulary: 'condition-module' });
  });

  it('never maps a partial match or a guess; the text is flagged UNMAPPED with no term', () => {
    for (const text of ['Severe cramps', 'cramp pain', 'head', 'PCOS and thyroid', '', ' ', 'x'.repeat(201)]) {
      expect(codeTerm('symptom', text), JSON.stringify(text)).toEqual({ termVocabulary: null, termCode: null, termDisplay: null, termVersion: null, termMapping: 'UNMAPPED' });
    }
  });

  it('keeps the term she chose whatever she wrote, and refuses a term that is not a current term of that vocabulary', () => {
    expect(codeTerm('symptom', 'my usual monthly pain', 'CRAMPS')).toMatchObject({ termCode: 'CRAMPS', termMapping: 'MAPPED' });
    expect(() => codeTerm('symptom', 'x', 'PCOS')).toThrow(BadRequestException);
    expect(() => codeTerm('symptom', 'x', 'cramps')).toThrow(BadRequestException);
    expect(() => codeTerm('symptom', 'x', 'NOT_A_TERM')).toThrow(BadRequestException);
    expect(() => codeTerm('condition-module', 'x', 'CRAMPS')).toThrow(BadRequestException);
  });

  it('does not offer a retired term for a new entry', () => {
    const vocabulary = VOCABULARY_BY_KEY.get('symptom')!;
    const original = vocabulary.terms;
    (vocabulary as { terms: unknown }).terms = original.map((item) => (item.code === 'CRAMPS' ? { ...item, status: 'DEPRECATED' as const, deprecatedIn: 2 } : item));
    try {
      expect(() => codeTerm('symptom', 'x', 'CRAMPS')).toThrow(BadRequestException);
      expect(codeTerm('symptom', 'Cramps').termMapping).toBe('UNMAPPED');
    } finally {
      (vocabulary as { terms: unknown }).terms = original;
    }
  });
});

describe('the migration backfill table equals the vocabularies', () => {
  const rows = [...MIGRATION.matchAll(/\('((?:[^']|'')*)', '((?:[^']|'')*)', '((?:[^']|'')*)', '((?:[^']|'')*)', (\d+)\)/g)].map((match) => ({
    vocabulary: match[1], spelling: match[2].replace(/''/g, "'"), code: match[3], display: match[4].replace(/''/g, "'"), version: Number(match[5]),
  }));

  it.each(['symptom', 'condition-module'])('carries every unambiguous spelling of %s row for row', (key) => {
    const vocabulary = VOCABULARY_BY_KEY.get(key)!;
    const expected = new Map<string, Set<string>>();
    for (const term of vocabulary.terms.filter((item) => item.status === 'ACTIVE')) {
      for (const spelling of [term.display, ...(term.synonyms ?? [])]) {
        const normalised = normaliseTermText(spelling);
        expected.set(normalised, (expected.get(normalised) ?? new Set()).add(term.code));
      }
    }
    // The backfill ran once, against version 1. Spellings added since are named here; stored rows were not rewritten.
    const laterSpellings: Record<string, string[]> = {
      symptom: ['fever', 'high temperature', 'raised temperature', 'chest pain', 'pain in my chest', 'breathlessness', 'shortness of breath', 'short of breath', 'difficulty breathing'],
      'condition-module': ['chronic migraine', 'menstrual migraine', 'migraine with aura', 'migraine without aura', 'pmos', 'hypothyroidism', 'hyperthyroidism'],
    };
    const added = laterSpellings[key] ?? [];
    for (const spelling of added) expect(expected.has(spelling), spelling).toBe(true);
    const want = [...expected].filter(([spelling, codes]) => codes.size === 1 && !added.includes(spelling)).map(([spelling, codes]) => `${spelling}|${[...codes][0]}|1`).sort();
    const have = rows.filter((row) => row.vocabulary === key).map((row) => `${row.spelling}|${row.code}|${row.version}`).sort();
    expect(have).toEqual(want);
    expect(want.length).toBeGreaterThan(5);
    for (const row of rows.filter((item) => item.vocabulary === key)) {
      expect(vocabulary.terms.find((term) => term.code === row.code)?.display).toBe(row.display);
    }
  });
});
