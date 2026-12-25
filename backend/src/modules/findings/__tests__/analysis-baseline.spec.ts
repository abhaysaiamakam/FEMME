import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { validatePatternsResponse } from '../../reproductive-analysis/analytics-response.js';
import { buildAnalyticsRequest, rowsFromRunInput } from '../../reproductive-analysis/analytics-request.js';
import { CYCLE_PATTERNS_ANALYSIS_KEY, PATTERN_FINDING_TYPES, toPatternOutput } from '../../reproductive-analysis/cycle-patterns.analysis.js';
import { CONTRACT_FIXTURES, CYCLE_PREDICTION_ANALYSIS_KEY } from '../../reproductive-analysis/cycle-prediction.analysis.js';
import { buildReproductiveRequest } from '../../reproductive-analysis/reproductive-request.js';
import { validateReproductiveResponse } from '../../reproductive-analysis/reproductive-response.js';
import type { AnalysisRunInput } from '../analysis-definition.js';
import { computeInputHash } from '../input-hash.js';
import { LOCAL, SEEDS, collected, emptyInput, sampleInput } from './analysis-samples.js';

/**
 * M11.4 B1: the eight analyses give the same results and input hashes as before this milestone. The file beside this one
 * was written once, before any analysis was touched; it is never regenerated to make a change pass.
 */
const BASELINE = join(import.meta.dirname, 'analysis-baseline.json');
const CONTRACT = join(import.meta.dirname, '../../../../../contracts/intelligence/fixtures');

const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const fixture = (folder: string, name: string) => {
  const raw = readFileSync(join(CONTRACT, folder, `${name}.request.json`));
  const response = JSON.parse(readFileSync(join(CONTRACT, folder, `${name}.${folder === 'cycle-analytics' ? 'patterns.' : ''}response.json`), 'utf8')) as unknown;
  return { raw, request: JSON.parse(raw.toString('utf8')) as { analysis_date: string; cycle_history: Array<{ id: string }>; observations: Array<{ id: string }>; variability_rule?: unknown }, response };
};
const serviceInput = (seed: number, tables: string[]): AnalysisRunInput => {
  const sample = sampleInput('x', ['CycleRecord'], seed);
  const cycles = sample.tables[0].rows.map((row) => ({ ...row, source: 'USER_ENTERED', verification: 'UNVERIFIED' }));
  return { ...sample, tables: tables.map((table) => ({ table: table as never, fingerprint: 'sample', rows: table === 'CycleRecord' ? cycles : [] })) };
};

async function current(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const definition of LOCAL) {
    const tables = await collected(definition);
    const type = definition.findingTypes[0];
    for (const [name, input] of [...SEEDS.map((seed) => [`seed-${seed}`, sampleInput(type, tables, seed)] as const), ['empty', emptyInput(type, tables)] as const]) {
      out[`${definition.key}/${name}`] = { hash: computeInputHash(definition, input), output: definition.run(structuredClone(input)) };
    }
  }
  for (const name of CONTRACT_FIXTURES) {
    const { raw, request, response } = fixture('reproductive', name);
    out[`${CYCLE_PREDICTION_ANALYSIS_KEY}/${name}`] = { output: validateReproductiveResponse(response, { raw, analysisDate: request.analysis_date, cycleRecordIds: request.cycle_history.map((record) => record.id) }) };
  }
  for (const name of readdirSync(join(CONTRACT, 'cycle-analytics')).filter((file) => file.endsWith('.request.json')).map((file) => file.replace('.request.json', '')).sort()) {
    const { raw, request, response } = fixture('cycle-analytics', name);
    const validated = validatePatternsResponse(response, { raw, analysisDate: request.analysis_date, cycleRecordIds: request.cycle_history.map((record) => record.id), observationIds: request.observations.map((item) => item.id), rule: null });
    for (const type of Object.keys(PATTERN_FINDING_TYPES)) out[`${CYCLE_PATTERNS_ANALYSIS_KEY}/${name}/${type}`] = { output: toPatternOutput(validated, type) };
  }
  for (const seed of SEEDS) {
    const prediction = serviceInput(seed, ['CycleRecord', 'Pregnancy', 'ContraceptionPeriod']);
    out[`${CYCLE_PREDICTION_ANALYSIS_KEY}/sent-${seed}`] = { hash: computeInputHash({ key: CYCLE_PREDICTION_ANALYSIS_KEY, version: 1 }, prediction), sent: sha(buildReproductiveRequest(prediction).body) };
    const patterns = serviceInput(seed, ['CycleRecord', 'Pregnancy', 'ReproductiveObservation']);
    out[`${CYCLE_PATTERNS_ANALYSIS_KEY}/sent-${seed}`] = { hash: computeInputHash({ key: CYCLE_PATTERNS_ANALYSIS_KEY, version: 1 }, patterns), sent: sha(buildAnalyticsRequest(rowsFromRunInput(patterns), patterns.evaluationDate, { kind: 'PATTERNS' }).body) };
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

describe('the eight analyses against their M11.4 baseline (B1)', () => {
  it('give the same results, input hashes and requests', async () => {
    const now = await current();
    if (process.env.WRITE_ANALYSIS_BASELINE === '1' && !existsSync(BASELINE)) writeFileSync(BASELINE, `${JSON.stringify(now, null, 1)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(BASELINE, 'utf8')));
  });
});
