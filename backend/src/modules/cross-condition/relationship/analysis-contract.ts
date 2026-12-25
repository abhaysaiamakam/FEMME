/**
 * The analyses a relationship declares in advance (M11.3 stage C, plan D3, D4; owner D11, D12). Part of
 * `cxi-relationship/1`: optional, so a relationship that only asks for features reads as before.
 *
 * Every number is the relationship's; the code only bounds what it may be. A run of event days is one event, and
 * `episodeFreeDays` says how many free days end a run (D11). Only the **exposure** analysis states a verdict. Everything
 * computed **over time** (counts per period, two series together, a personal baseline) is **descriptive only** (D12).
 */
export const PHASES = ['MENSTRUAL', 'FOLLICULAR', 'PERIOVULATORY', 'LUTEAL'] as const;

export type ExposureWindow =
  | { phase: (typeof PHASES)[number]; lutealDays: number; periovulatoryDays: number | null }
  | { daysBefore: number; daysAfter: number };

export type Per = 'cycle' | 'month';
export type Measure = 'count' | 'value';

/**
 * How much she must have been logging away from the window before anything may be said about it (M11.5, G4). A day with
 * no entry is not a day without the symptom: without this, logging mostly around her period would look like a link to it.
 * `minOutsideShare`: of the days outside the window, the share with an entry; `minOutsideToInside`: that share over the
 * share inside. Neither can be zero.
 */
export interface Coverage {
  minOutsideShare: number;
  minOutsideToInside: number;
}

/** A pattern is stated only if it is in her earlier and her later cycles (M11.5, G9): the least cycles in each half. */
export interface Halves {
  minCycles: number;
}

/** A change she records, by the domain it is read from (M11.5, G3 and G11). */
export const CHANGES = ['medications', 'contraception'] as const;
export type ChangeKind = (typeof CHANGES)[number];

export type Analysis =
  | { type: 'frequency'; of: string; per: Per }
  | { type: 'exposure'; of: string; window: ExposureWindow; alpha: number; minEvents: number; coverage: Coverage; halves: Halves; alsoRecorded?: string[] }
  /** In how many of her cycles the window held an event (M11.5, G1): counts only. Stated at `cycles` in `of`, or more. */
  | { type: 'recurrence'; of: string; window: ExposureWindow; atLeast: { cycles: number; of: number }; coverage: Coverage; halves: Halves; alsoRecorded?: string[]; changes?: ChangeKind[] }
  /** Her cycle lengths against limits the approved relationship states (M11.5, G2): counts only. */
  | { type: 'cycle-lengths'; shorterThan: number; longerThan: number }
  /** Days with an event in equal periods before and since each recorded start of a change (M11.5, G3). */
  | { type: 'before-after'; of: string; change: ChangeKind; days: number; minLoggedShare: number }
  | { type: 'over-time'; of: string; per: Per; measure: Measure }
  | { type: 'together'; first: string; second: string; per: Per; minPairs: number }
  | { type: 'baseline'; of: string; per: Per; measure: Measure; recentPeriods: number; spreadMultiple: number; minSpread: number; minHistory: number; minRecent: number };

/** What the parser needs to know about the relationship's inputs. */
export interface AnalysisInputInfo {
  isEvent: (name: string) => boolean;
  /** Whether the input has a numeric value (a measurement or a laboratory test named by its code). */
  isMeasured: (name: string) => boolean;
  hasCycles: boolean;
  /** Whether a name such as `symptoms.sleep_disturbance` is a record the engine can read. */
  isRecordName: (name: string) => boolean;
  /** The domains the relationship requires. */
  hasDomain: (domain: string) => boolean;
}

/** The records a window analysis names to be counted beside its events (G10): at most five, each once. */
function parseAlso(kind: string, raw: unknown, info: AnalysisInputInfo): string[] | undefined | string {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5 || new Set(raw).size !== raw.length || !raw.every((name) => typeof name === 'string' && info.isRecordName(name))) {
    return `${kind}: "alsoRecorded" must name one to five records the engine reads`;
  }
  return [...(raw as string[])];
}

const KEYS: Readonly<Record<Analysis['type'], readonly string[]>> = {
  frequency: ['type', 'of', 'per'],
  exposure: ['type', 'of', 'window', 'alpha', 'minEvents', 'coverage', 'halves', 'alsoRecorded'],
  recurrence: ['type', 'of', 'window', 'atLeast', 'coverage', 'halves', 'alsoRecorded', 'changes'],
  'cycle-lengths': ['type', 'shorterThan', 'longerThan'],
  'before-after': ['type', 'of', 'change', 'days', 'minLoggedShare'],
  'over-time': ['type', 'of', 'per', 'measure'],
  together: ['type', 'first', 'second', 'per', 'minPairs'],
  baseline: ['type', 'of', 'per', 'measure', 'recentPeriods', 'spreadMultiple', 'minSpread', 'minHistory', 'minRecent'],
};

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const whole = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const between = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function parseWindow(raw: unknown): ExposureWindow | string {
  if (!isObject(raw)) return 'exposure: "window" must be an object';
  if ('phase' in raw) {
    if (!onlyKeys(raw, ['phase', 'lutealDays', 'periovulatoryDays'])) return 'exposure: an unknown window setting';
    const phase = PHASES.find((item) => item === raw.phase);
    if (!phase) return 'exposure: an unknown phase';
    if (!whole(raw.lutealDays, 1, 60)) return 'exposure: "lutealDays" must be a whole number of days';
    if (raw.periovulatoryDays !== undefined && !whole(raw.periovulatoryDays, 1, 30)) return 'exposure: "periovulatoryDays" must be a whole number of days';
    if (phase === 'PERIOVULATORY' && raw.periovulatoryDays === undefined) return 'exposure: the periovulatory phase needs "periovulatoryDays"';
    return { phase, lutealDays: raw.lutealDays, periovulatoryDays: (raw.periovulatoryDays as number | undefined) ?? null };
  }
  if (!onlyKeys(raw, ['daysBefore', 'daysAfter']) || !whole(raw.daysBefore, 0, 60) || !whole(raw.daysAfter, 0, 60)) {
    return 'exposure: a window around period starts needs "daysBefore" and "daysAfter"';
  }
  return { daysBefore: raw.daysBefore, daysAfter: raw.daysAfter };
}

/** The two gates every analysis about a window declares; a text says what is wrong with them. */
function parseGates(kind: string, raw: Record<string, unknown>): { coverage: Coverage; halves: Halves } | string {
  const { coverage, halves } = raw;
  if (!isObject(coverage) || !onlyKeys(coverage, ['minOutsideShare', 'minOutsideToInside']) || !between(coverage.minOutsideShare, 0.01, 1) || !between(coverage.minOutsideToInside, 0.01, 10)) {
    return `${kind}: "coverage" needs "minOutsideShare" and "minOutsideToInside", neither of them zero`;
  }
  if (!isObject(halves) || !onlyKeys(halves, ['minCycles']) || !whole(halves.minCycles, 1, 500)) return `${kind}: "halves" needs "minCycles"`;
  return { coverage: { minOutsideShare: coverage.minOutsideShare, minOutsideToInside: coverage.minOutsideToInside }, halves: { minCycles: halves.minCycles } };
}

export function parseAnalysis(raw: unknown, info: AnalysisInputInfo, episodeFreeDays: number | null): Analysis | string {
  if (!isObject(raw)) return 'an analysis is not an object';
  const type = raw.type;
  if (typeof type !== 'string' || !Object.hasOwn(KEYS, type)) return 'an unknown analysis type';
  const kind = type as Analysis['type'];
  if (!onlyKeys(raw, KEYS[kind])) return `${kind}: an unknown setting`;
  const event = (value: unknown): value is string => typeof value === 'string' && info.isEvent(value);
  if (kind === 'cycle-lengths') {
    if (!info.hasCycles) return 'cycle-lengths: needs "cycles" among the required inputs';
    if (!whole(raw.shorterThan, 1, 120) || !whole(raw.longerThan, raw.shorterThan as number, 366)) return 'cycle-lengths: "shorterThan" and "longerThan" must be days, in order';
    return { type: kind, shorterThan: raw.shorterThan, longerThan: raw.longerThan };
  }
  const per = raw.per === 'cycle' || raw.per === 'month' ? raw.per : null;
  const needCycles = per === 'cycle' && !info.hasCycles ? `${kind}: needs "cycles" among the required inputs` : null;
  const measure = raw.measure === 'count' || raw.measure === 'value' ? raw.measure : null;
  const subject = raw.of;

  if (kind === 'together') {
    if (!event(raw.first) || !event(raw.second) || raw.first === raw.second) return 'together: "first" and "second" must be two event inputs';
    if (!per) return 'together: "per" must be "cycle" or "month"';
    if (!whole(raw.minPairs, 1, 1_000)) return 'together: "minPairs" must be a whole number';
    return needCycles ?? { type: kind, first: raw.first, second: raw.second, per, minPairs: raw.minPairs };
  }
  if (!event(subject)) return `${kind}: "of" must be an event input`;

  if (kind === 'exposure') {
    if (!info.hasCycles) return 'exposure: needs "cycles" among the required inputs';
    if (episodeFreeDays === null) return 'exposure: needs "episodeFreeDays"';
    if (!between(raw.alpha, 1e-6, 0.5)) return 'exposure: "alpha" must be between 0 and 0.5';
    if (!whole(raw.minEvents, 1, 10_000)) return 'exposure: "minEvents" must be a whole number';
    const window = parseWindow(raw.window);
    if (typeof window === 'string') return window;
    const gates = parseGates(kind, raw);
    if (typeof gates === 'string') return gates;
    const also = parseAlso(kind, raw.alsoRecorded, info);
    if (typeof also === 'string') return also;
    return { type: kind, of: subject, window, alpha: raw.alpha, minEvents: raw.minEvents, ...gates, ...(also ? { alsoRecorded: also } : {}) };
  }
  if (kind === 'recurrence') {
    if (!info.hasCycles) return 'recurrence: needs "cycles" among the required inputs';
    const atLeast = raw.atLeast;
    if (!isObject(atLeast) || !onlyKeys(atLeast, ['cycles', 'of']) || !whole(atLeast.of, 1, 100) || !whole(atLeast.cycles, 1, atLeast.of)) return 'recurrence: "atLeast" needs "cycles" out of "of"';
    const window = parseWindow(raw.window);
    if (typeof window === 'string') return window.replace('exposure', kind);
    const gates = parseGates(kind, raw);
    if (typeof gates === 'string') return gates;
    const also = parseAlso(kind, raw.alsoRecorded, info);
    if (typeof also === 'string') return also;
    const changes = raw.changes;
    if (changes !== undefined && (!Array.isArray(changes) || changes.length === 0 || new Set(changes).size !== changes.length || !changes.every((item) => (CHANGES as readonly unknown[]).includes(item)))) {
      return 'recurrence: "changes" must name medications, contraception or both';
    }
    return { type: kind, of: subject, window, atLeast: { cycles: atLeast.cycles, of: atLeast.of }, ...gates, ...(also ? { alsoRecorded: also } : {}), ...(changes ? { changes: [...(changes as ChangeKind[])] } : {}) };
  }
  if (kind === 'before-after') {
    const change = CHANGES.find((item) => item === raw.change);
    if (!change || !info.hasDomain(change)) return 'before-after: "change" must be medications or contraception, among the required inputs';
    if (!whole(raw.days, 1, 366)) return 'before-after: "days" must be a whole number of days';
    if (!between(raw.minLoggedShare, 0.01, 1)) return 'before-after: "minLoggedShare" must be more than zero';
    return { type: kind, of: subject, change, days: raw.days, minLoggedShare: raw.minLoggedShare };
  }
  if (!per) return `${kind}: "per" must be "cycle" or "month"`;
  if (needCycles) return needCycles;
  if (kind === 'frequency') return { type: kind, of: subject, per };
  if (!measure) return `${kind}: "measure" must be "count" or "value"`;
  if (measure === 'value' && !info.isMeasured(subject)) return `${kind}: only a named measurement or laboratory test has a value`;
  if (kind === 'over-time') return { type: kind, of: subject, per, measure };
  if (!whole(raw.recentPeriods, 1, 100)) return 'baseline: "recentPeriods" must be a whole number';
  if (!between(raw.spreadMultiple, 0.1, 100)) return 'baseline: "spreadMultiple" is out of range';
  if (!between(raw.minSpread, 0, 1e9)) return 'baseline: "minSpread" must be at least 0';
  if (!whole(raw.minHistory, 1, 1_000) || !whole(raw.minRecent, 1, 100)) return 'baseline: "minHistory" and "minRecent" must be whole numbers';
  return { type: kind, of: subject, per, measure, recentPeriods: raw.recentPeriods, spreadMultiple: raw.spreadMultiple, minSpread: raw.minSpread, minHistory: raw.minHistory, minRecent: raw.minRecent };
}
