import { IntelligenceResponseError } from '../../reproductive-analysis/validation-helpers.js';
import { sha256 } from '../../reproductive-analysis/intelligence-client.js';
import type { WireTest } from './analysis-inputs.js';

/**
 * The request to and response from the service's cross-condition route (`cxi-analyses/1`, M11.3 stage C). The response is
 * checked strictly: the same identifiers and kinds in the same order, exactly the fields of each kind, and the hash of the
 * bytes that were sent. **A field that would state a verdict, a p-value or an interval for anything over time makes the
 * whole response invalid** (owner D12): it cannot reach a result even if the service were to send one.
 */
export const ANALYSES_PATH = '/internal/v1/cross-condition/analyses';
export const ANALYSES_CONTRACT = 'cxi-analyses/1';
export const MAX_TESTS = 40;

export const VERDICTS = ['MORE_THAN_EXPECTED', 'LESS_THAN_EXPECTED', 'NO_CLEAR_DIFFERENCE', 'NOT_ENOUGH_DATA', 'TOO_LARGE'] as const;
const POSITIONS = ['ABOVE_HER_USUAL', 'BELOW_HER_USUAL', 'WITHIN_HER_USUAL'] as const;

type Kind = WireTest['kind'];
type Check = (value: unknown) => boolean;

const number: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const numberOrNull: Check = (value) => value === null || number(value);
const count: Check = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const countOrNull: Check = (value) => value === null || count(value);
const oneOf = (allowed: readonly string[]): Check => (value) => typeof value === 'string' && allowed.includes(value);

const FIELDS: Readonly<Record<Kind, Record<string, Check>>> = {
  exposure: { verdict: oneOf(VERDICTS), observed: numberOrNull, expected: numberOrNull, p_value: numberOrNull, interval_low: numberOrNull, interval_high: numberOrNull },
  frequency: {
    status: oneOf(['COMPUTED', 'NOT_ENOUGH_DATA']), periods: count, total: countOrNull, periods_with_any: countOrNull, mean: numberOrNull, median: numberOrNull, minimum: countOrNull, maximum: countOrNull,
  },
  series: {
    status: oneOf(['COMPUTED', 'NOT_ENOUGH_DATA']), points: count, first: numberOrNull, last: numberOrNull, minimum: numberOrNull, maximum: numberOrNull, median: numberOrNull, earlier_median: numberOrNull, later_median: numberOrNull,
  },
  pair: { status: oneOf(['COMPUTED', 'NOT_ENOUGH_DATA', 'TOO_LARGE']), pairs: count, tau: (value) => value === null || (number(value) && Math.abs(value as number) <= 1) },
  baseline: {
    status: oneOf(['COMPUTED', 'NOT_ENOUGH_DATA']), usual: numberOrNull, spread: numberOrNull, threshold: numberOrNull, recent_median: numberOrNull,
    positions: (value) => Array.isArray(value) && value.every(oneOf(POSITIONS)),
  },
};

export type WireResult = { kind: Kind } & Record<string, unknown>;

export function buildAnalysesRequest(tests: readonly WireTest[]): Buffer {
  return Buffer.from(JSON.stringify({ contract: ANALYSES_CONTRACT, tests: tests.map((test, i) => ({ id: `t${i}`, ...test })) }), 'utf8');
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (reason: string): never => {
  throw new IntelligenceResponseError(reason);
};
const exactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

export function validateAnalysesResponse(response: unknown, sent: Buffer, tests: readonly WireTest[]): WireResult[] {
  if (!isObject(response) || !exactly(response, ['contract', 'request_sha256', 'results'])) return fail('shape');
  if (response.contract !== ANALYSES_CONTRACT) return fail('contract');
  if (response.request_sha256 !== sha256(sent)) return fail('request hash');
  const results = response.results;
  if (!Array.isArray(results) || results.length !== tests.length) return fail('result count');
  return results.map((raw, i) => {
    const kind = tests[i].kind;
    const fields = FIELDS[kind];
    if (!isObject(raw) || !exactly(raw, ['id', 'kind', ...Object.keys(fields)])) return fail('result fields');
    if (raw.id !== `t${i}` || raw.kind !== kind) return fail('result identity');
    for (const [name, check] of Object.entries(fields)) if (!check(raw[name])) return fail(`field ${name}`);
    const { id: _id, ...rest } = raw;
    return rest as WireResult;
  });
}
