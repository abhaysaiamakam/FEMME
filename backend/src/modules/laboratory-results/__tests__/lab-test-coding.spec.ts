import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AMBIGUOUS_LAB_NAMES, LAB_PANELS, LAB_TEST_TERMS, LABORATORY_TEST_VOCABULARY, labSpelling } from '../../vocabularies/laboratory-tests.js';
import { LAB_SPELLINGS, candidatesFor, chooseLabTest, codeLabTest, rereadable } from '../lab-test-coding.js';

const byText = (a: string[], b: string[]) => a.join('\t').localeCompare(b.join('\t'));

/** LOINC's check digit: the mod 10 (Luhn) digit of the number before the hyphen. */
function loincCheckDigit(body: string): number {
  let sum = 0;
  body.split('').reverse().forEach((char, index) => {
    let digit = Number(char);
    if (index % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  });
  return (10 - (sum % 10)) % 10;
}

describe('the laboratory vocabulary (M5.5 stage A; HDF-032, D2, D15)', () => {
  it('is well formed: unique codes and LOINC codes, each LOINC code with a correct check digit, every panel used', () => {
    expect(LABORATORY_TEST_VOCABULARY).toMatchObject({ key: 'laboratory-test', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
    const codes = LAB_TEST_TERMS.map((term) => term.code);
    expect(new Set(codes).size).toBe(codes.length);
    const loincs = LAB_TEST_TERMS.map((term) => term.loinc);
    expect(new Set(loincs).size).toBe(loincs.length);
    for (const term of LAB_TEST_TERMS) {
      const [body, check] = term.loinc.split('-');
      expect(term.loinc, term.code).toMatch(/^\d{1,7}-\d$/);
      expect(Number(check), `${term.code} ${term.loinc}`).toBe(loincCheckDigit(body));
      expect(term.loincDisplay.length).toBeGreaterThan(5);
      expect(Object.keys(LAB_PANELS)).toContain(term.panel);
    }
    expect(new Set(LAB_TEST_TERMS.map((term) => term.panel))).toEqual(new Set(Object.keys(LAB_PANELS)));
    expect(LAB_TEST_TERMS.length).toBeGreaterThanOrEqual(40);
  });

  it('carries the LOINC notice its licence requires', () => {
    const source = readFileSync(join(process.cwd(), 'src/modules/vocabularies/laboratory-tests.ts'), 'utf8');
    expect(source).toMatch(/copyright Regenstrief Institute, Inc\./);
    expect(source).toMatch(/https:\/\/loinc\.org\/license/);
    expect(LABORATORY_TEST_VOCABULARY.source).toMatch(/loinc\.org\/license/);
  });

  it('gives no spelling to two tests, and never makes an ambiguous name a test', () => {
    expect(LAB_SPELLINGS.size).toBeGreaterThan(150);
    for (const spelling of Object.keys(AMBIGUOUS_LAB_NAMES)) expect(LAB_SPELLINGS.has(spelling), spelling).toBe(false);
    for (const { candidates } of Object.values(AMBIGUOUS_LAB_NAMES)) for (const code of candidates) expect(LAB_TEST_TERMS.some((term) => term.code === code)).toBe(true);
  });

  it('keeps free and total apart, and fasting and random apart', () => {
    expect(codeLabTest('Free T4').testCode).toBe('T4_FREE');
    expect(codeLabTest('T4 Total').testCode).toBe('T4_TOTAL');
    expect(codeLabTest('FT3').testCode).toBe('T3_FREE');
    expect(codeLabTest('Total T3').testCode).toBe('T3_TOTAL');
    expect(codeLabTest('Fasting Blood Sugar').testCode).toBe('GLUCOSE_FASTING');
    expect(codeLabTest('RBS').testCode).toBe('GLUCOSE_RANDOM');
  });
});

describe('reading a printed name (D3)', () => {
  it.each([
    ['TSH', 'TSH'],
    ['S. TSH', 'TSH'],
    ['Serum TSH', 'TSH'],
    ['Thyroid-Stimulating Hormone', 'TSH'],
    ['THYROID STIMULATING HORMONE', 'TSH'],
    ['  thyroid   stimulating\thormone ', 'TSH'],
    ['Hemoglobin', 'HAEMOGLOBIN'],
    ['Haemoglobin (Hb)', null],
    ['HbA1c', 'HBA1C'],
    ['SGPT (ALT)', 'ALT'],
    ['25-OH Vitamin D', 'VITAMIN_D_25OH'],
    ['Anti-Müllerian Hormone', 'AMH'],
  ])('%s maps to %s, exactly', (name, code) => {
    const coding = codeLabTest(name);
    expect(coding.testCode).toBe(code);
    if (code) expect(coding).toMatchObject({ testMapping: 'EXACT', testVocabulary: 'laboratory-test', testVersion: 1, testMappingReason: null, testLoinc: LAB_TEST_TERMS.find((t) => t.code === code)!.loinc });
    else expect(coding).toMatchObject({ testMapping: 'UNMAPPED', testMappingReason: 'NO_MATCH', testLoinc: null });
  });

  it.each(['TSH level', 'Thyroid stimulatng hormone', 'TSH-3', 'Free T4 (FT4)', 'Blood test', 'Ferritn', ''])('never maps %j by similarity or in part', (name) => {
    expect(codeLabTest(name)).toMatchObject({ testCode: null, testMapping: 'UNMAPPED' });
  });

  it.each([
    ['T3', 'FREE_OR_TOTAL_NOT_STATED', ['T3_FREE', 'T3_TOTAL']],
    ['S. T4', 'FREE_OR_TOTAL_NOT_STATED', ['T4_FREE', 'T4_TOTAL']],
    ['Glucose', 'FASTING_OR_RANDOM_NOT_STATED', ['GLUCOSE_FASTING', 'GLUCOSE_RANDOM']],
    ['LDL Cholesterol', 'METHOD_NOT_STATED', ['LDL_CALCULATED', 'LDL_DIRECT']],
  ])('leaves %s unmapped, says why, and offers her the tests it could be', (name, reason, candidates) => {
    expect(codeLabTest(name)).toMatchObject({ testCode: null, testMapping: 'UNMAPPED', testMappingReason: reason });
    expect(candidatesFor(name)).toEqual(candidates);
  });

  it('refuses to read a name too long to be a test name', () => {
    expect(codeLabTest('TSH'.repeat(100))).toMatchObject({ testMapping: 'UNMAPPED', testMappingReason: 'TOO_LONG' });
  });

  it('spells names one way: case, spacing, punctuation and a leading serum do not matter, nothing else is ignored', () => {
    expect(labSpelling('S. T.S.H.')).toBe('t s h');
    expect(labSpelling('Serum Ferritin')).toBe('ferritin');
    expect(labSpelling('Serum')).toBe('serum');
    expect(labSpelling('HbA1c %')).toBe('hba1c %');
  });
});

describe('her choice (D4, D5)', () => {
  it('is a current test or none, and is never replaced by reading the name again', () => {
    expect(chooseLabTest('FERRITIN')).toMatchObject({ testCode: 'FERRITIN', testMapping: 'CHOSEN', testLoinc: '2276-4' });
    expect(chooseLabTest(null)).toMatchObject({ testCode: null, testMapping: 'DECLINED' });
    expect(() => chooseLabTest('NOT_A_TEST')).toThrow(/not a current laboratory test/);
    expect([rereadable('CHOSEN'), rereadable('DECLINED')]).toEqual([false, false]);
    expect([rereadable('EXACT'), rereadable('UNMAPPED'), rereadable('LEGACY_UNCHECKED')]).toEqual([true, true, true]);
  });
});

describe('the migration reads existing results exactly as the code does', () => {
  const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261211010000_lab_test_coding/migration.sql'), 'utf8');
  const block = sql.slice(sql.indexOf('-- BEGIN LAB SPELLINGS'), sql.indexOf('-- END LAB SPELLINGS'));

  it('holds every spelling of the vocabulary and nothing else', () => {
    const rows = [...block.matchAll(/^ {2}\('((?:[^']|'')*)', '([A-Z0-9_]+)', '((?:[^']|'')*)', '([0-9-]+)'\)/gm)].map((m) => [m[1].replace(/''/g, "'"), m[2], m[3].replace(/''/g, "'"), m[4]]);
    const expected = [...LAB_SPELLINGS].map(([spelling, term]) => [spelling, term.code, term.display, term.loinc]).sort(byText);
    expect(rows.sort(byText)).toEqual(expected);
  });

  it('holds every ambiguous name with its reason and nothing else', () => {
    const rows = [...block.matchAll(/^ {2}\('([^']+)', '([A-Z_]+)'\)/gm)].map((m) => [m[1], m[2]]).sort(byText);
    expect(rows).toEqual(Object.entries(AMBIGUOUS_LAB_NAMES).map(([spelling, { reason }]) => [spelling, reason]).sort(byText));
  });
});
