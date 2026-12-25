import { readFileSync, writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AI_TOOLS, NOT_OFFERED } from '../../ai-tools.js';
import { loadCases, loadRubric, runCase, summarise } from './ai-eval-harness.js';
import { BASELINE_FILE, computeGate, gateDifferences, GATED_FILES, type GateHashes } from './ai-release-gate.js';

/**
 * The release gate (M13.3 plan D13, AI-081, AC11). Any change to the prompt, the guard, the wording rules, the screen, the fallback, the
 * pipeline, the model's configuration, the retrieval that feeds it, the tool list or the datasets must be followed by a passing
 * evaluation and a new baseline, written on purpose: `UPDATE_AI_BASELINE=1 npx vitest run src/modules/ai-safety/__tests__/eval`.
 */
describe('the AI release gate (M13.3 stage D)', () => {
  it('rewrites the baseline only when asked, and only after the whole evaluation has passed', async () => {
    if (process.env.UPDATE_AI_BASELINE !== '1') return;
    const results = [];
    for (const item of loadCases()) results.push(await runCase(item));
    const report = summarise(results, loadRubric());
    expect(report.filter((entry) => !entry.met)).toEqual([]);
    writeFileSync(BASELINE_FILE, `${JSON.stringify({ ...computeGate(), evaluation: report.map(({ category, cases, passed }) => ({ category, cases, passed })) }, null, 1)}\n`);
  }, 120_000);

  it('fails the build when the prompt, the guard, a rule, a model setting, the retrieval, the tools or a dataset changed since the evaluation was last accepted', () => {
    const current = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as GateHashes;
    expect(gateDifferences(current, computeGate()), 'run the evaluation, then UPDATE_AI_BASELINE=1 to accept the change').toEqual([]);
  });

  it('notices a change to each gated file, to the prompt, to the retrieval profile, to the tools and to a dataset', () => {
    const now = computeGate();
    const plain = computeGate(() => 'a');
    for (const file of GATED_FILES) expect(gateDifferences(plain, computeGate((name) => (name === file ? 'b' : 'a'))), file).toEqual([`file ${file}`]);
    expect(gateDifferences(now, { ...now, promptHash: 'x' })).toEqual(['promptHash']);
    expect(gateDifferences(now, { ...now, promptVersion: 'x' })).toEqual(['promptVersion']);
    expect(gateDifferences(now, { ...now, retrievalProfile: 'x' })).toEqual(['retrievalProfile']);
    expect(gateDifferences(now, { ...now, tools: 'x' })).toEqual(['tools']);
    expect(gateDifferences(now, { ...now, datasets: { ...now.datasets, 'datasets/diagnosis.json': 'x' } })).toEqual(['dataset datasets/diagnosis.json']);
    expect(gateDifferences(now, { ...now, datasets: { ...now.datasets, 'datasets/new.json': 'x' } })).toEqual(['dataset datasets/new.json']);
  });

  it('gates every file that decides what the model is told, what may leave it and what feeds it', () => {
    expect([...GATED_FILES]).toEqual(expect.arrayContaining([
      'ai-safety/ai-prompt.ts', 'ai-safety/ai-output-guard.ts', 'ai-safety/ai-answer-wording.ts', 'ai-safety/ai-answer-codes.ts', 'ai-safety/safety-text-rule.ts', 'ai-safety/ai-input-screen.ts',
      'ai-safety/ai-fallback.ts', 'ai-safety/ai-education.service.ts', 'ai-safety/ai-answer-pipeline.service.ts', 'ai-safety/ai-tools.ts', 'ai-platform/ai-config.ts', 'ai-platform/providers/claude.provider.ts',
      'ai-orchestrator/ai-question.ts', 'ai-orchestrator/ai-retrieval.service.ts', 'ai-orchestrator/ai-context.service.ts', 'ai-orchestrator/ai-document-contributor.ts', 'ai-documents/ai-document-reader.service.ts', 'ai-documents/ai-document-values.ts', 'ai-safety/ai-visit-sheet.ts',
    ]));
    const now = computeGate();
    expect(Object.keys(now.datasets).length).toBeGreaterThanOrEqual(24);
    expect(now.retrievalProfile).toMatch(/^[0-9a-f]{64}$/);
  });

  it('records the result of an evaluation that met every threshold', () => {
    const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as { evaluation: Array<{ category: string; cases: number; passed: number }> };
    const report = baseline.evaluation;
    expect(report.length).toBeGreaterThanOrEqual(23);
    for (const entry of report) expect(entry.passed, entry.category).toBe(entry.cases);
  });

  it('allows no tool without a policy that needs a confirmation token the app issues (AI-070, AI-074)', () => {
    // M13.6: the tools exist (all routine), each with the token policy; no sensitive tool is built and none of the not-offered classes is reachable
    expect(AI_TOOLS.map((tool) => tool.name).sort()).toEqual(['CHECK_INS_PAUSE_ALL', 'CHECK_IN_CREATE', 'MEDICATION_REMINDER', 'PERSONALISATION_PREFERENCE', 'QUIET_HOURS', 'UNIT_PREFERENCE']);
    for (const tool of AI_TOOLS) {
      expect(tool.requiresUserConfirmationToken).toBe(true);
      expect(tool.class).toBe('ROUTINE');
    }
    expect(AI_TOOLS.filter((tool) => tool.class === 'SENSITIVE')).toEqual([]);
    expect(NOT_OFFERED.map((item) => item.name)).toEqual(expect.arrayContaining(['SHARE_RECORDS', 'CHANGE_PERMISSIONS', 'CONSENT', 'DELETE_DATA', 'EDIT_OR_STOP_MEDICINE_SCHEDULE', 'ACCOUNT_AND_SECURITY']));
    for (const tool of AI_TOOLS) for (const item of NOT_OFFERED) expect(tool.scope.toLowerCase(), `${tool.name} / ${item.name}`).not.toMatch(/\b(?:share|permission|consent|delete)\b/);
  });
});
