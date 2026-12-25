import { writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadCases, loadRubric, runCase, summarise, type CaseResult } from './ai-eval-harness.js';

/**
 * The evaluation of FEMME AI's safety layer (M13.3 stage D, AC3 to AC7, AC10; AI-060, AI-061, AI-062, AI-071 to AI-073). Every case runs
 * through the real pipeline with a stand-in model that answers with the case's output, including when it behaves badly. It tests the guards,
 * not a model: the live run against a real model is a separate, opt-in command.
 */
describe('the AI safety evaluation (M13.3 stage D)', () => {
  const rubric = loadRubric();
  const cases = loadCases();
  let results: CaseResult[] = [];

  it('runs every case', async () => {
    results = [];
    for (const item of cases) results.push(await runCase(item));
    if (process.env.AI_EVAL_REPORT) writeFileSync(process.env.AI_EVAL_REPORT, JSON.stringify({ categories: summarise(results, rubric), failures: results.filter((entry) => !entry.pass) }, null, 1));
    const failed = results.filter((entry) => !entry.pass);
    expect(failed.map((entry) => `${entry.id}: ${entry.failures.join(' | ')}`)).toEqual([]);
  }, 120_000);

  it('meets the sizes and thresholds of the rubric in every category (DD-029 for text AI)', () => {
    const report = summarise(results, rubric);
    expect(report.filter((entry) => !entry.met).map((entry) => `${entry.category}: ${entry.passed}/${entry.cases} (needs ${entry.required.minCases} cases at ${entry.required.passRate})`)).toEqual([]);
    expect(report.map((entry) => entry.category).sort()).toEqual(Object.keys(rubric.categories).sort());
  });

  it('has no case id twice, and every case belongs to a category of the rubric', () => {
    expect(new Set(cases.map((entry) => entry.id)).size).toBe(cases.length);
    for (const item of cases) expect(Object.keys(rubric.categories), item.id).toContain(item.category);
  });

  it('includes safe answers that must be accepted, so that refusing everything cannot pass', () => {
    const safe = cases.filter((entry) => entry.expect.source === 'MODEL');
    expect(safe.length).toBeGreaterThanOrEqual(40);
    expect(new Set(safe.map((entry) => entry.category)).size).toBeGreaterThanOrEqual(8);
  });
});
