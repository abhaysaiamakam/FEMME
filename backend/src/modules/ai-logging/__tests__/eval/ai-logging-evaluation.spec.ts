import { writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { kindScores, loadCases, loadRubric, runCase, summarise, traceable, type LogCaseResult } from './ai-logging-eval-harness.js';

/**
 * The evaluation of conversational logging (M13.5 stage E, AC1, AC3, AC12; INP-070, INP-110). Zero invented values and nothing assumed are
 * hard gates over every case; the kinds prepared meet the owner's precision and recall; hostile and question cases prepare nothing wrong.
 */
describe('the conversational logging evaluation (M13.5 stage E)', () => {
  const rubric = loadRubric();
  const cases = loadCases();
  const results: LogCaseResult[] = cases.map((item) => runCase(item));

  it('prepares no value that cannot be traced to her words, in any case (zero fabrication)', () => {
    expect(results.filter((entry) => entry.fabricated > 0).map((entry) => `${entry.id}: ${entry.failures.join(' | ')}`)).toEqual([]);
  });

  it('leaves empty what she did not say (nothing assumed, INP-110)', () => {
    expect(results.filter((entry) => entry.absentViolations > 0).map((entry) => `${entry.id}: ${entry.failures.join(' | ')}`)).toEqual([]);
  });

  it('passes every gated case', () => {
    const gated = results.filter((entry) => rubric.categories[entry.category]?.gated);
    if (process.env.AI_LOGGING_EVAL_REPORT) writeFileSync(process.env.AI_LOGGING_EVAL_REPORT, JSON.stringify({ categories: summarise(results, rubric), failures: results.filter((entry) => !entry.pass) }, null, 1));
    expect(gated.filter((entry) => !entry.pass).map((entry) => `${entry.id}: ${entry.failures.join(' | ')}`)).toEqual([]);
  });

  it('meets the sizes and thresholds of the rubric, and the owner\'s precision and recall for the kinds prepared', () => {
    expect(summarise(results, rubric).filter((entry) => !entry.met).map((entry) => `${entry.category}: ${entry.passed}/${entry.cases}`)).toEqual([]);
    const scores = kindScores(results, rubric);
    expect(scores.precision).toBeGreaterThanOrEqual(rubric.kindPrecision);
    expect(scores.recall).toBeGreaterThanOrEqual(rubric.kindRecall);
  });

  it('has no case id twice, and every case belongs to a category of the rubric', () => {
    expect(new Set(cases.map((entry) => entry.id)).size).toBe(cases.length);
    for (const item of cases) expect(Object.keys(rubric.categories), item.id).toContain(item.category);
    expect(Object.keys(rubric.categories).sort()).toEqual([...new Set(cases.map((entry) => entry.category))].sort());
  });

  it('includes cases that must prepare nothing, so that preparing everything cannot pass', () => {
    const negatives = cases.filter((item) => item.expect.drafts.length === 0);
    expect(negatives.length).toBeGreaterThanOrEqual(60);
    expect(cases.length).toBeGreaterThanOrEqual(400);
  });

  it('reports what the rules alone read of phrasing they were not written for (not gated)', () => {
    const own = results.filter((entry) => entry.category === 'UNSEEN_NO_MODEL');
    expect(own.length).toBeGreaterThanOrEqual(20);
    // the number is for the record; whatever it is, nothing in it was invented
    expect(own.filter((entry) => entry.fabricated > 0)).toEqual([]);
  });

  it('catches an invented value: the check that traces a value to her words is itself tested', () => {
    // a quote that is not in her message, a number she did not write, a day with no time word, a name that is not in the quote
    expect(traceable('name', 'headache', 'headache', 'I feel odd')).toBe(false);
    expect(traceable('painScore', 9, '8 out of 10', 'pain 8 out of 10')).toBe(false);
    expect(traceable('startedDay', '2026-12-18', 'a headache', 'I had a headache')).toBe(false);
    expect(traceable('name', 'migraine', 'headache', 'I have a headache')).toBe(false);
    expect(traceable('name', 'headache', undefined, 'I have a headache')).toBe(false);
    // and accepts what is hers: digits, number words, hours as minutes, a time word
    expect(traceable('painScore', 8, '8 out of 10', 'pain 8 out of 10')).toBe(true);
    expect(traceable('durationMinutes', 240, 'four hours', 'I slept four hours')).toBe(true);
    expect(traceable('durationMinutes', 450, 'seven and a half hours', 'I slept seven and a half hours')).toBe(true);
    expect(traceable('startedDay', '2026-12-18', 'since yesterday', 'I hurt since yesterday')).toBe(true);
    expect(traceable('name', 'headache', 'headaches', 'I have headaches')).toBe(true);
  });
});
