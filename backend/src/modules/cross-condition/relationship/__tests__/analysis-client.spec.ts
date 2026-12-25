import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { sha256 } from '../../../reproductive-analysis/intelligence-client.js';
import { buildAnalysesRequest, validateAnalysesResponse } from '../analysis-client.js';
import type { WireTest } from '../analysis-inputs.js';

/** The same files the Python route test uses: what the backend sends is what the service answers, field for field. */
const FIXTURES = join(import.meta.dirname, '../../../../../../contracts/intelligence/fixtures/cross-condition');
const shared = JSON.parse(readFileSync(join(FIXTURES, 'analyses.request.json'), 'utf8')) as { contract: string; tests: Array<{ id: string } & Record<string, unknown>> };
const answer = JSON.parse(readFileSync(join(FIXTURES, 'analyses.response.json'), 'utf8')) as { contract: string; results: Array<Record<string, unknown>> };
const tests = shared.tests.map(({ id: _id, ...test }) => test as unknown as WireTest);
const sent = buildAnalysesRequest(tests);
const reply = (change: (value: Array<Record<string, unknown>>) => void = () => undefined, extra: Record<string, unknown> = {}) => {
  const results = structuredClone(answer.results);
  change(results);
  return { contract: answer.contract, request_sha256: sha256(sent), results, ...extra };
};

describe('the shared contract cxi-analyses/1', () => {
  it('the backend builds exactly the shared request and accepts exactly the shared answer', () => {
    expect(JSON.parse(sent.toString('utf8'))).toEqual(shared);
    const results = validateAnalysesResponse(reply(), sent, tests);
    expect(results.map((item) => item.kind)).toEqual(tests.map((item) => item.kind));
    expect(results[0]).toMatchObject({ verdict: 'MORE_THAN_EXPECTED' });
  });

  it.each<[string, unknown]>([
    ['not an object', []], ['another contract', reply(undefined, { contract: 'cxi-analyses/2' })], ['an extra top field', reply(undefined, { note: 'x' })],
    ['another request hash', reply(undefined, { request_sha256: 'a'.repeat(64) })], ['a result fewer', reply((r) => r.pop())],
    ['results out of order', reply((r) => r.reverse())], ['another identifier', reply((r) => { r[0].id = 't9'; })], ['another kind', reply((r) => { r[0].kind = 'series'; })],
    ['an unknown verdict', reply((r) => { r[0].verdict = 'CAUSES'; })], ['a missing field', reply((r) => { delete r[0].p_value; })],
    ['a number as text', reply((r) => { r[0].observed = '0.5'; })], ['a strength beyond one', reply((r) => { r[4].tau = 1.5; })],
    ['an unknown position', reply((r) => { r[5].positions = ['HIGH']; })],
  ])('refuses %s', (_name, response) => {
    expect(() => validateAnalysesResponse(response, sent, tests)).toThrow(/INTELLIGENCE_RESPONSE_INVALID/);
  });

  it.each([2, 3, 4, 5, 6])('a verdict, p-value or interval on over-time result %d makes the whole answer invalid (D12)', (index) => {
    for (const [field, value] of [['verdict', 'MORE_THAN_EXPECTED'], ['p_value', 0.01], ['interval_low', 0], ['slope', 1], ['direction', 'INCREASING']] as const) {
      expect(() => validateAnalysesResponse(reply((r) => { r[index][field] = value; }), sent, tests), field).toThrow(/result fields/);
    }
  });
});
