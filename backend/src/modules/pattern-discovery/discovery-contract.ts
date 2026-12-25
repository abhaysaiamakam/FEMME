import { ContraceptionMethod } from '../../generated/prisma/client.js';
import { parseInput, type RelationshipInput } from '../cross-condition/relationship/relationship-contract.js';

/**
 * What an approved **search definition** must say (M11.6 plan D3, D4, D9; contract `cxi-discovery/1`): the pairs that
 * may be searched and every number. **No window, minimum or level is written here**; the bounds only refuse a mistyped
 * value. Anything unknown is refused, never ignored. Pure.
 */
export const DISCOVERY_SCHEMA = 'cxi-discovery/1';
/** The registry key of the one search definition. A CALCULATION_METHOD rule, approved by two people. */
export const DISCOVERY_RULE_KEY = 'pattern-discovery';
export const MAX_PAIRS = 60;

/** Plan D4: symptom entries, the migraine episodes she marked and pain she added details to. Nothing else. */
const SEARCHABLE: ReadonlySet<string> = new Set(['symptoms', 'migraine-episodes', 'pain-details']);
/** A marked episode hangs on a headache entry, so pairing the two would only find the entry twice. */
const EPISODE_CODE = 'HEADACHE';

/** Who a definition may search (amendment 3): a woman who states her periods have stopped, or one who records them. */
export const MODES = ['PAST_MENOPAUSE', 'CYCLING'] as const;
export type SearchMode = (typeof MODES)[number];
/** The most a smoothing width may be: a wider one let a strong three-day effect through in the research. A statistician is to confirm it. */
export const MAX_SMOOTHING_WIDTH = 3;

/** What the reviewer sets for the search of women who record their periods; none has a default. */
export interface CyclingSpec {
  /** As the service takes them. */
  settings: {
    smoothing_width: number;
    prior_days: number;
    block_prior_events: number;
    block_scale_limit: number;
    longest_cycle_days: number;
    reach_days: number;
    min_complete_cycles: number;
  };
  /** Days left out after a pregnancy ends. */
  daysAfterPregnancy: number;
  /** The contraception methods that count as hormonal: days under one are left out, and a woman using one now is not searched. */
  hormonalMethods: string[];
}

export interface DiscoverySpec {
  /** Which kinds of woman this definition searches. */
  modes: SearchMode[];
  /** Every input named by a pair, once each, in the order first named. */
  inputs: RelationshipInput[];
  /** Positions in `inputs`: B (the second) beginning within the window after A (the first). */
  pairs: Array<[number, number]>;
  /** How long since the last period she states before she is searched (amendment 2, B2): the reviewer's number. Null unless that mode is listed. */
  minDaysSinceLastPeriod: number | null;
  cycling: CyclingSpec | null;
  numbers: {
    first_offset: number;
    last_offset: number;
    episode_free_days: number;
    alpha: number;
    look_days: number;
    min_span_days: number;
    min_logged_share: number;
    min_events: number;
    min_anchor_events: number;
    min_period_starts: number;
    cycle_edges: number[];
    block_days: number;
    recent_days: number;
    recent_alpha: number;
  };
}

export type ParsedSearch = { ok: true; spec: DiscoverySpec } | { ok: false; detail: string };

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const whole = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value > min && value <= max;

const WHOLE_NUMBERS = {
  firstOffset: [0, 366], lastOffset: [0, 366], episodeFreeDays: [1, 30], lookDays: [1, 3660], minSpanDays: [1, 3660],
  minEvents: [1, 1000], minAnchorEvents: [1, 1000], minPeriodStarts: [1, 100], blockDays: [1, 3660], recentDays: [1, 3660],
} as const;
const SETTINGS = ['schema', 'modes', 'pairs', 'alpha', 'recentAlpha', 'minLoggedShare', 'cycleEdges', 'minDaysSinceLastPeriod', 'cycling', ...Object.keys(WHOLE_NUMBERS)];
const CYCLING_SETTINGS = ['smoothingWidth', 'priorDays', 'blockPriorEvents', 'blockScaleLimit', 'longestCycleDays', 'reachDays', 'minCompleteCycles', 'daysAfterPregnancy', 'hormonalMethods'];

/** Why two inputs would be linked by how they are recorded rather than by what happens, or null. */
function sameEntry(a: RelationshipInput, b: RelationshipInput): string | null {
  const [first, second] = [a, b].sort((x, y) => x.domain.localeCompare(y.domain));
  if (first.domain === 'pain-details' && second.domain === 'symptoms' && first.code === second.code) return 'a pain detail and the entry it is on';
  if (first.domain === 'migraine-episodes' && second.code === EPISODE_CODE) return 'a marked episode and the headache it is on';
  return null;
}

function parseCycling(raw: unknown): CyclingSpec | string {
  if (!isObject(raw) || Object.keys(raw).length !== CYCLING_SETTINGS.length || !Object.keys(raw).every((key) => CYCLING_SETTINGS.includes(key))) return '"cycling" must state every one of its settings and no other';
  if (!whole(raw.smoothingWidth, 0, MAX_SMOOTHING_WIDTH)) return `"smoothingWidth" must be a whole number of days from 0 to ${MAX_SMOOTHING_WIDTH}`;
  if (!whole(raw.priorDays, 1, 3660) || !whole(raw.longestCycleDays, 2, 3660) || !whole(raw.reachDays, 1, 366) || !whole(raw.minCompleteCycles, 1, 1000) || !whole(raw.daysAfterPregnancy, 0, 3660)) return '"cycling" has a number outside what it may be';
  if (!between(raw.blockPriorEvents, 0, 1000) || typeof raw.blockScaleLimit !== 'number' || !(raw.blockScaleLimit >= 1 && raw.blockScaleLimit <= 100)) return '"blockPriorEvents" and "blockScaleLimit" must be numbers in their range';
  const methods = raw.hormonalMethods;
  if (!Array.isArray(methods) || methods.length === 0 || new Set(methods).size !== methods.length || !methods.every((method) => typeof method === 'string' && (Object.values(ContraceptionMethod) as string[]).includes(method))) return '"hormonalMethods" must list at least one known contraception method, each once';
  return {
    settings: {
      smoothing_width: raw.smoothingWidth, prior_days: raw.priorDays, block_prior_events: raw.blockPriorEvents, block_scale_limit: raw.blockScaleLimit,
      longest_cycle_days: raw.longestCycleDays, reach_days: raw.reachDays, min_complete_cycles: raw.minCompleteCycles,
    },
    daysAfterPregnancy: raw.daysAfterPregnancy,
    hormonalMethods: methods as string[],
  };
}

export function parseSearch(requiredInputs: readonly string[], parameters: unknown): ParsedSearch {
  const fail = (detail: string): ParsedSearch => ({ ok: false, detail });
  if (!isObject(parameters) || parameters.schema !== DISCOVERY_SCHEMA || Object.keys(parameters).some((key) => !SETTINGS.includes(key))) {
    return fail(`parameters must be a "${DISCOVERY_SCHEMA}" object with no unknown setting`);
  }
  for (const [key, [min, max]] of Object.entries(WHOLE_NUMBERS)) {
    if (!whole(parameters[key], min, max)) return fail(`"${key}" must be a whole number from ${min} to ${max}`);
  }
  const { pairs, alpha, recentAlpha, minLoggedShare, cycleEdges } = parameters;
  if (!between(alpha, 0, 0.5)) return fail('"alpha" must be above 0 and at most 0.5');
  const modes = parameters.modes;
  if (!Array.isArray(modes) || modes.length === 0 || new Set(modes).size !== modes.length || !modes.every((mode) => (MODES as readonly unknown[]).includes(mode))) return fail('"modes" must list who is searched: PAST_MENOPAUSE, CYCLING or both');
  const past = modes.includes('PAST_MENOPAUSE');
  const cycling = modes.includes('CYCLING');
  // what belongs to a kind of woman not searched is not allowed beside it: an unused number is a number nobody checked
  if (past !== ('minDaysSinceLastPeriod' in parameters)) return fail('"minDaysSinceLastPeriod" goes with PAST_MENOPAUSE and with no other mode');
  if (past && !whole(parameters.minDaysSinceLastPeriod, 1, 36_600)) return fail('"minDaysSinceLastPeriod" must be a whole number of days');
  if (cycling !== ('cycling' in parameters)) return fail('"cycling" goes with CYCLING and with no other mode');
  const cyclingSpec = cycling ? parseCycling(parameters.cycling) : null;
  if (typeof cyclingSpec === 'string') return fail(cyclingSpec);
  if (!between(recentAlpha, 0, 0.5)) return fail('"recentAlpha" must be above 0 and at most 0.5');
  if (!between(minLoggedShare, 0, 1)) return fail('"minLoggedShare" must be above 0 and at most 1');
  if ((parameters.firstOffset as number) > (parameters.lastOffset as number)) return fail('the window ends before it starts');
  if (!Array.isArray(cycleEdges) || cycleEdges.length === 0 || cycleEdges.length > 20 || !cycleEdges.every((edge, i) => whole(edge, -366, 366) && (i === 0 || edge > (cycleEdges[i - 1] as number)))) {
    return fail('"cycleEdges" must be whole numbers of days, in order');
  }
  if (!Array.isArray(pairs) || pairs.length === 0 || pairs.length > MAX_PAIRS) return fail(`between one and ${MAX_PAIRS} pairs`);

  const inputs: RelationshipInput[] = [];
  const positions = new Map<string, number>();
  const tried = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const pair of pairs as unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((name) => typeof name === 'string')) return fail('a pair is two input names');
    const read: RelationshipInput[] = [];
    for (const name of pair as string[]) {
      const input = parseInput(name);
      if ('problem' in input) return fail(`${input.problem}: ${input.detail}`);
      if (!SEARCHABLE.has(input.domain)) return fail(`${input.domain} may not be searched`);
      // "any symptom" is not a thing that can be paired
      if (input.domain !== 'migraine-episodes' && input.code === null) return fail(`${input.domain} must be narrowed to one symptom`);
      read.push(input);
    }
    if (read[0].name === read[1].name) return fail('a pair of one thing with itself');
    const same = sameEntry(read[0], read[1]);
    if (same) return fail(same);
    const identity = JSON.stringify(pair);
    if (tried.has(identity)) return fail('a pair listed twice');
    tried.add(identity);
    out.push(read.map((input) => {
      if (!positions.has(input.name)) {
        positions.set(input.name, inputs.length);
        inputs.push(input);
      }
      return positions.get(input.name)!;
    }) as [number, number]);
  }
  // the rule's own list of what it reads must be exactly what it reads: the pairs' inputs and the cycles
  const named = new Set(['cycles', ...positions.keys()]);
  if (requiredInputs.length !== named.size || !requiredInputs.every((name) => named.has(name))) return fail('the required inputs must be "cycles" and every input a pair names');

  return {
    ok: true,
    spec: {
      inputs,
      pairs: out,
      modes: modes as SearchMode[],
      minDaysSinceLastPeriod: past ? (parameters.minDaysSinceLastPeriod as number) : null,
      cycling: cyclingSpec,
      numbers: {
        first_offset: parameters.firstOffset as number,
        last_offset: parameters.lastOffset as number,
        episode_free_days: parameters.episodeFreeDays as number,
        alpha,
        look_days: parameters.lookDays as number,
        min_span_days: parameters.minSpanDays as number,
        min_logged_share: minLoggedShare,
        min_events: parameters.minEvents as number,
        min_anchor_events: parameters.minAnchorEvents as number,
        min_period_starts: parameters.minPeriodStarts as number,
        cycle_edges: cycleEdges as number[],
        block_days: parameters.blockDays as number,
        recent_days: parameters.recentDays as number,
        recent_alpha: recentAlpha,
      },
    },
  };
}
