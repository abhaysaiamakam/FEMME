import { sha256 } from '../reproductive-analysis/intelligence-client.js';
import { IntelligenceResponseError } from '../reproductive-analysis/validation-helpers.js';
import type { DiscoverySpec } from './discovery-contract.js';
import type { DiscoveryNumbers } from './discovery-inputs.js';

/**
 * The request to and response from the service's discovery route (`cxi-discovery/1`, M11.6 stage B). The response is
 * checked strictly: the hash of the bytes sent, every pair asked for in the order asked, exactly the fields of the
 * contract and counts that do not contradict each other.
 */
export const DISCOVERY_PATH = '/internal/v1/discovery/search';
export const DISCOVERY_CONTRACT = 'cxi-discovery/1';

export const SEARCH_STATUSES = ['SEARCHED', 'NOT_YET_DUE', 'TOO_SHORT', 'LOGGING_TOO_THIN', 'CYCLE_CHECK_NOT_POSSIBLE', 'TOO_FEW_CYCLES', 'TOO_LARGE'] as const;
export const PAIR_CODES = ['STATED', 'TOO_FEW_EVENTS', 'NOT_BEYOND_CHANCE', 'EXPLAINED_BY_CYCLE', 'EXPLAINED_BY_TIME', 'NOT_IN_BOTH_HALVES', 'NOT_SEEN_RECENTLY'] as const;

export interface WirePair {
  first: number;
  second: number;
  code: (typeof PAIR_CODES)[number];
  events: number;
  hits: number;
  days: number;
  window_days: number;
  /** How many the thing's own pattern across her cycles expected in the windows; 0 where that is not worked out. */
  expected: number;
}

export interface WireSearch {
  status: (typeof SEARCH_STATUSES)[number];
  look: number;
  /** Day numbers of the records searched: from the first, up to and not including the second. */
  first_day: number;
  end_day: number;
  results: WirePair[];
  profiles: Array<{ index: number; points: Array<[number, number]> }>;
}

/** `version` is the registry's own number for the approved definition: a later version may claim less (amendment 2, B3). */
export function buildDiscoveryRequest(spec: DiscoverySpec, version: number, numbers: DiscoveryNumbers): Buffer {
  // the settings for cycles go with that mode and with no other
  const cycling = numbers.mode === 'CYCLING' ? { cycling: spec.cycling!.settings } : {};
  return Buffer.from(JSON.stringify({ contract: DISCOVERY_CONTRACT, definition: { pairs: spec.pairs, ...spec.numbers }, definition_version: version, ...numbers, ...cycling }), 'utf8');
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const exactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const fail = (reason: string): never => {
  throw new IntelligenceResponseError(reason);
};

/** A thing's pattern across her cycles, for the things of the pairs asked about and no other. */
function profiles(raw: unknown, spec: DiscoverySpec): WireSearch['profiles'] {
  if (!Array.isArray(raw) || raw.length > spec.inputs.length) return fail('profiles');
  const seen = new Set<number>();
  return raw.map((item) => {
    if (!isObject(item) || !exactly(item, ['index', 'points']) || !Number.isInteger(item.index) || (item.index as number) < 0 || (item.index as number) >= spec.inputs.length || seen.has(item.index as number)) return fail('profile');
    seen.add(item.index as number);
    const points = item.points;
    if (!Array.isArray(points) || points.length > 1_000 || !points.every((point) => Array.isArray(point) && point.length === 2 && Number.isInteger(point[0]) && typeof point[1] === 'number' && point[1] >= 0 && point[1] <= 1)) return fail('profile points');
    return { index: item.index as number, points: points as Array<[number, number]> };
  });
}

export function validateDiscoveryResponse(response: unknown, sent: Buffer, spec: DiscoverySpec): WireSearch {
  if (!isObject(response) || !exactly(response, ['contract', 'status', 'look', 'pairs_searched', 'first_day', 'end_day', 'results', 'profiles', 'request_sha256'])) return fail('shape');
  if (response.contract !== DISCOVERY_CONTRACT) return fail('contract');
  if (response.request_sha256 !== sha256(sent)) return fail('request hash');
  const status = SEARCH_STATUSES.find((item) => item === response.status);
  if (!status || !count(response.look)) return fail('status');
  const { first_day, end_day } = response;
  if (!Number.isInteger(first_day) || !Number.isInteger(end_day) || (end_day as number) < (first_day as number)) return fail('days searched');
  const results = response.results;
  const expected = status === 'SEARCHED' ? spec.pairs.length : 0;
  if (!Array.isArray(results) || results.length !== expected || response.pairs_searched !== expected) return fail('result count');
  return {
    status,
    look: response.look,
    first_day: first_day as number,
    end_day: end_day as number,
    profiles: profiles(response.profiles, spec),
    results: results.map((raw, i) => {
      if (!isObject(raw) || !exactly(raw, ['first', 'second', 'code', 'events', 'hits', 'days', 'window_days', 'expected'])) return fail('result fields');
      if (raw.first !== spec.pairs[i][0] || raw.second !== spec.pairs[i][1]) return fail('result identity');
      if (!PAIR_CODES.some((code) => code === raw.code)) return fail('code');
      const { events, hits, days, window_days } = raw;
      if (!count(events) || !count(hits) || !count(days) || !count(window_days) || hits > events || window_days > days || events > days) return fail('counts');
      if (typeof raw.expected !== 'number' || !Number.isFinite(raw.expected) || raw.expected < 0) return fail('expected');
      return raw as unknown as WirePair;
    }),
  };
}
