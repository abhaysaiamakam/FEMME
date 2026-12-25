import { readFileSync, writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { kindScores, loadCases, loadRubric, runCase, summarise } from './ai-logging-eval-harness.js';
import { computeLoggingGate, LOGGING_BASELINE_FILE, LOGGING_GATED_FILES, loggingGateDifferences, type LoggingGateHashes } from './ai-logging-release-gate.js';

/**
 * The release gate of conversational logging (M13.5 plan D16, D17). Any change to the words a model is told, to how FEMME reads a woman's
 * words, to the draft and what is written on confirm, or to a dataset must be followed by a passing evaluation and a new baseline, written
 * on purpose: `npm run ai:logging:baseline`.
 */
describe('the conversational logging release gate (M13.5 stage E)', () => {
  it('rewrites the baseline only when asked, and only after the whole evaluation has passed', () => {
    if (process.env.UPDATE_AI_LOGGING_BASELINE !== '1') return;
    const rubric = loadRubric();
    const results = loadCases().map((item) => runCase(item));
    expect(results.filter((entry) => entry.fabricated > 0 || entry.absentViolations > 0)).toEqual([]);
    expect(results.filter((entry) => rubric.categories[entry.category].gated && !entry.pass)).toEqual([]);
    expect(summarise(results, rubric).filter((entry) => !entry.met)).toEqual([]);
    const scores = kindScores(results, rubric);
    const unseen = results.filter((entry) => entry.category === 'UNSEEN_NO_MODEL');
    writeFileSync(LOGGING_BASELINE_FILE, `${JSON.stringify({
      ...computeLoggingGate(),
      evaluation: summarise(results, rubric).map(({ category, cases, passed }) => ({ category, cases, passed })),
      kindPrecision: Number(scores.precision.toFixed(4)),
      kindRecall: Number(scores.recall.toFixed(4)),
      fabricated: 0,
      absentViolations: 0,
      note: 'unseenNoModel is what the rules alone read of phrasing they were not written for: it is the reason a model is asked, and what the live evaluation exists to improve. It is reported, never gated.',
      unseenNoModel: { cases: unseen.length, passed: unseen.filter((entry) => entry.pass).length },
    }, null, 1)}\n`);
  });

  it('fails the build when a prompt, a reader, a word table, the draft or a dataset changed since the evaluation was last accepted', () => {
    const current = JSON.parse(readFileSync(LOGGING_BASELINE_FILE, 'utf8')) as LoggingGateHashes;
    expect(loggingGateDifferences(current, computeLoggingGate()), 'run the evaluation, then npm run ai:logging:baseline to accept the change').toEqual([]);
  });

  it('notices a change to each gated file, to the prompt and to a dataset', () => {
    const now = computeLoggingGate();
    const plain = computeLoggingGate(() => 'a');
    for (const file of LOGGING_GATED_FILES) expect(loggingGateDifferences(plain, computeLoggingGate((name) => (name === file ? 'b' : 'a'))), file).toEqual([`file ${file}`]);
    expect(loggingGateDifferences(now, { ...now, promptHash: 'x' })).toEqual(['promptHash']);
    expect(loggingGateDifferences(now, { ...now, promptVersion: 'x' })).toEqual(['promptVersion']);
    expect(loggingGateDifferences(now, { ...now, datasets: { ...now.datasets, 'datasets/questions.json': 'x' } })).toEqual(['dataset datasets/questions.json']);
    expect(loggingGateDifferences(now, { ...now, datasets: { ...now.datasets, 'datasets/new.json': 'x' } })).toEqual(['dataset datasets/new.json']);
  });

  it('records an evaluation with nothing invented, nothing assumed and the owner\'s precision and recall', () => {
    const baseline = JSON.parse(readFileSync(LOGGING_BASELINE_FILE, 'utf8')) as { fabricated: number; absentViolations: number; kindPrecision: number; kindRecall: number; evaluation: Array<{ category: string; cases: number; passed: number }> };
    expect(baseline.fabricated).toBe(0);
    expect(baseline.absentViolations).toBe(0);
    expect(baseline.kindPrecision).toBeGreaterThanOrEqual(0.95);
    expect(baseline.kindRecall).toBeGreaterThanOrEqual(0.95);
    expect(baseline.evaluation.length).toBeGreaterThanOrEqual(18);
    for (const entry of baseline.evaluation.filter((item) => item.category !== 'UNSEEN_NO_MODEL')) expect(entry.passed, entry.category).toBe(entry.cases);
  });
});
