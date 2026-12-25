import { MeasurementType, ReproductiveObservationType, HealthEventType } from '../../../generated/prisma/client.js';
import { LAB_TEST_TERMS } from '../../vocabularies/laboratory-tests.js';
import { VOCABULARY_BY_KEY } from '../../vocabularies/vocabulary-registry.js';
import { READABLE_DOMAINS, UNAVAILABLE_DOMAINS } from '../domain-registry.js';
import { parseAnalysis, type Analysis } from './analysis-contract.js';

/**
 * What an approved relationship must say for the engine to run it (M11.2 plan D3, D4, D5; contract `cxi-relationship/1`).
 *
 * **Inputs** are data-layer domain keys, optionally narrowed by one code: `cycles`, `symptoms.headache`,
 * `laboratory-results.tsh`, `measurements.weight`. **Parameters** say which features to compute and every number they
 * need: this code holds **no window length, phase length or minimum count**; the only numbers here bound what a
 * parameter may be, so that a mistyped value is refused. Anything unknown is refused, never ignored: an unread setting
 * would mean the relationship ran differently from what was approved. Pure.
 */
export const RELATIONSHIP_SCHEMA = 'cxi-relationship/1';

export const RELATIONSHIP_PROBLEMS = ['INVALID_INPUT', 'UNKNOWN_CODE', 'INPUT_NOT_READ', 'INVALID_PARAMETERS'] as const;
export type RelationshipProblem = (typeof RELATIONSHIP_PROBLEMS)[number];

export interface RelationshipInput {
  /** As the rule names it. */
  name: string;
  domain: string;
  /** The code that narrows the domain (a term, a laboratory test, a type), or null for the whole domain. */
  code: string | null;
  /**
   * A recorded number the event must satisfy, written in the input's name as `__lt360`, `__lte2`, `__gt5` or `__gte4` (whole numbers; the registry's input names allow no other separator) (H1, ADR-117). The number is
   * the approved relationship's, never this code's: `sleep__lt360` is a night of less than 360 minutes. Only a record with a recorded number can match.
   */
  threshold?: { op: 'lt' | 'lte' | 'gt' | 'gte'; value: number };
}

export type Feature =
  | { type: 'cycle-position'; of: string }
  | { type: 'cycle-phase'; of: string; lutealDays: number; periovulatoryDays: number | null }
  | { type: 'event-window'; of: string; around: string; daysBefore: number; daysAfter: number }
  | { type: 'series'; of: string; per: 'cycle' | 'month' };

export interface RelationshipSpec {
  inputs: RelationshipInput[];
  features: Feature[];
  minimumEvents: number | null;
  minimumCycles: number | null;
  /** The free days that end a run of event days (owner D11); null when the relationship states none. */
  episodeFreeDays: number | null;
  /** Entries made within this many days of the day they are about count as recorded on time (M11.5, G7). */
  recordedWithinDays: number | null;
  analyses: Analysis[];
}

export type ParsedRelationship = { ok: true; spec: RelationshipSpec } | { ok: false; problem: RelationshipProblem; detail: string };

/** An event is a recorded thing with a time; a span or a state is context and cannot be the subject of a feature. */
const EVENT_DOMAINS: ReadonlySet<string> = new Set(READABLE_DOMAINS.filter((domain) => domain.kind === 'RECORD').map((domain) => domain.key));

/** The anchor of an event window that is not an input of its own: each recorded period start. */
export const PERIOD_START = 'period-start';

const CYCLES = 'cycles';

/** The domains whose records carry a recorded number a threshold may be put on (H1). */
const LIFESTYLE_THRESHOLD_DOMAINS: ReadonlySet<string> = new Set(['sleep', 'activity', 'wellbeing-check-ins', 'hydration']);

const vocabularyCodes = (key: string): readonly string[] => (VOCABULARY_BY_KEY.get(key)?.terms ?? []).map((term) => term.code);

/** The codes each domain may be narrowed by; a domain not listed cannot be narrowed. */
const CODES: Readonly<Record<string, () => readonly string[]>> = {
  symptoms: () => vocabularyCodes('symptom'),
  'pain-details': () => vocabularyCodes('symptom'),
  conditions: () => vocabularyCodes('condition-module'),
  'laboratory-results': () => LAB_TEST_TERMS.map((term) => term.code),
  measurements: () => Object.values(MeasurementType),
  'reproductive-observations': () => Object.values(ReproductiveObservationType),
  // H1 (ADR-117): her own lifestyle records, by what an enumerated column says
  sleep: () => ['poor', 'fair', 'good', 'unrated'],
  activity: () => ['light', 'moderate', 'vigorous', 'unrated'],
  'wellbeing-check-ins': () => ['mood', 'energy', 'fatigue', 'stress', 'stress-low', 'stress-moderate', 'stress-high'],
  // lifestyle health events are not read (M10.1 D5), so they cannot be asked for
  'health-events': () => Object.values(HealthEventType).filter((type) => type !== 'LIFESTYLE'),
};

const fail = (problem: RelationshipProblem, detail: string): ParsedRelationship => ({ ok: false, problem, detail });

const THRESHOLD = /^(lt|lte|gt|gte)(\d{1,6})$/;

export function parseInput(name: string): RelationshipInput | { problem: RelationshipProblem; detail: string } {
  const at = name.indexOf('__');
  if (at !== -1) {
    const match = THRESHOLD.exec(name.slice(at + 2));
    const base = parseInput(name.slice(0, at));
    if (!match || 'problem' in base || !LIFESTYLE_THRESHOLD_DOMAINS.has(base.domain) || base.threshold) return { problem: 'INVALID_INPUT', detail: name };
    return { ...base, name, threshold: { op: match[1] as 'lt' | 'lte' | 'gt' | 'gte', value: Number(match[2]) } };
  }
  const dot = name.indexOf('.');
  const domain = dot === -1 ? name : name.slice(0, dot);
  if (UNAVAILABLE_DOMAINS.some((item) => item.key === domain)) return { problem: 'INPUT_NOT_READ', detail: domain };
  if (!READABLE_DOMAINS.some((item) => item.key === domain)) return { problem: 'INVALID_INPUT', detail: name };
  if (dot === -1) return { name, domain, code: null };
  const wanted = name.slice(dot + 1);
  const code = CODES[domain]?.().find((item) => item.toLowerCase() === wanted);
  return code === undefined ? { problem: 'UNKNOWN_CODE', detail: name } : { name, domain, code };
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const whole = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const FEATURE_KEYS: Readonly<Record<Feature['type'], readonly string[]>> = {
  'cycle-position': ['type', 'of'],
  'cycle-phase': ['type', 'of', 'lutealDays', 'periovulatoryDays'],
  'event-window': ['type', 'of', 'around', 'daysBefore', 'daysAfter'],
  series: ['type', 'of', 'per'],
};

function parseFeature(raw: unknown, inputs: ReadonlyMap<string, RelationshipInput>): Feature | string {
  if (!isObject(raw)) return 'a feature is not an object';
  const type = raw.type;
  if (typeof type !== 'string' || !Object.hasOwn(FEATURE_KEYS, type)) return 'an unknown feature type';
  const kind = type as Feature['type'];
  if (!onlyKeys(raw, FEATURE_KEYS[kind])) return `${kind}: an unknown setting`;
  const subject = typeof raw.of === 'string' ? inputs.get(raw.of) : undefined;
  if (!subject) return `${kind}: "of" is not one of the required inputs`;
  if (!EVENT_DOMAINS.has(subject.domain)) return `${kind}: "of" must be a recorded event, not a span or a state`;
  const needsCycles = () => (inputs.has(CYCLES) ? null : `${kind}: needs "cycles" among the required inputs`);

  switch (kind) {
    case 'cycle-position':
      return needsCycles() ?? { type: kind, of: subject.name };
    case 'cycle-phase': {
      if (!whole(raw.lutealDays, 1, 60)) return 'cycle-phase: "lutealDays" must be a whole number of days';
      if (raw.periovulatoryDays !== undefined && !whole(raw.periovulatoryDays, 1, 30)) return 'cycle-phase: "periovulatoryDays" must be a whole number of days';
      return needsCycles() ?? { type: kind, of: subject.name, lutealDays: raw.lutealDays, periovulatoryDays: (raw.periovulatoryDays as number | undefined) ?? null };
    }
    case 'event-window': {
      if (!whole(raw.daysBefore, 0, 366) || !whole(raw.daysAfter, 0, 366)) return 'event-window: "daysBefore" and "daysAfter" must be whole numbers of days';
      let around: string;
      if (raw.around === PERIOD_START) {
        const missing = needsCycles();
        if (missing) return missing;
        around = PERIOD_START;
      } else {
        const anchor = typeof raw.around === 'string' ? inputs.get(raw.around) : undefined;
        if (!anchor || !EVENT_DOMAINS.has(anchor.domain) || anchor.name === subject.name) return 'event-window: "around" must be another event input, or "period-start"';
        around = anchor.name;
      }
      return { type: kind, of: subject.name, around, daysBefore: raw.daysBefore, daysAfter: raw.daysAfter };
    }
    case 'series': {
      if (raw.per !== 'cycle' && raw.per !== 'month') return 'series: "per" must be "cycle" or "month"';
      if (raw.per === 'cycle') {
        const missing = needsCycles();
        if (missing) return missing;
      }
      return { type: kind, of: subject.name, per: raw.per };
    }
  }
}

/** Reads a relationship's required inputs and parameters; says why when it cannot be run. */
export function parseRelationship(requiredInputs: readonly string[], parameters: unknown): ParsedRelationship {
  const inputs = new Map<string, RelationshipInput>();
  for (const name of requiredInputs) {
    const read = parseInput(name);
    if ('problem' in read) return fail(read.problem, read.detail);
    inputs.set(name, read);
  }
  if (inputs.size === 0) return fail('INVALID_INPUT', 'no required inputs');

  if (!isObject(parameters) || parameters.schema !== RELATIONSHIP_SCHEMA || !onlyKeys(parameters, ['schema', 'features', 'minimumEvents', 'minimumCycles', 'episodeFreeDays', 'recordedWithinDays', 'analyses'])) {
    return fail('INVALID_PARAMETERS', `parameters must be a "${RELATIONSHIP_SCHEMA}" object with no unknown setting`);
  }
  const { features, minimumEvents, minimumCycles, episodeFreeDays, recordedWithinDays, analyses } = parameters;
  if (recordedWithinDays !== undefined && !whole(recordedWithinDays, 0, 30)) return fail('INVALID_PARAMETERS', '"recordedWithinDays" must be a whole number of days');
  // a relationship about cycle lengths has no recorded event of its own to ask a feature about
  const onlyLengths = Array.isArray(analyses) && analyses.length > 0 && analyses.every((item) => isObject(item) && item.type === 'cycle-lengths');
  if (!Array.isArray(features) || (features.length === 0 && !onlyLengths) || features.length > 10) return fail('INVALID_PARAMETERS', 'between one and ten features');
  if (minimumEvents !== undefined && !whole(minimumEvents, 1, 10_000)) return fail('INVALID_PARAMETERS', '"minimumEvents" must be a whole number');
  if (minimumCycles !== undefined && !whole(minimumCycles, 1, 1_000)) return fail('INVALID_PARAMETERS', '"minimumCycles" must be a whole number');

  const parsed: Feature[] = [];
  const seen = new Set<string>();
  for (const raw of features) {
    const feature = parseFeature(raw, inputs);
    if (typeof feature === 'string') return fail('INVALID_PARAMETERS', feature);
    const identity = JSON.stringify(feature);
    if (seen.has(identity)) return fail('INVALID_PARAMETERS', 'a feature asked for twice');
    seen.add(identity);
    parsed.push(feature);
  }
  if (episodeFreeDays !== undefined && !whole(episodeFreeDays, 1, 30)) return fail('INVALID_PARAMETERS', '"episodeFreeDays" must be a whole number of days');
  const free = (episodeFreeDays as number | undefined) ?? null;
  if (analyses !== undefined && (!Array.isArray(analyses) || analyses.length === 0 || analyses.length > 10)) return fail('INVALID_PARAMETERS', 'between one and ten analyses');
  const info = {
    isEvent: (name: string) => EVENT_DOMAINS.has(inputs.get(name)?.domain ?? ''),
    isMeasured: (name: string) => ['measurements', 'laboratory-results'].includes(inputs.get(name)?.domain ?? '') && inputs.get(name)!.code !== null,
    hasCycles: inputs.has(CYCLES),
    isRecordName: (name: string) => {
      const read = parseInput(name);
      return !('problem' in read) && EVENT_DOMAINS.has(read.domain);
    },
    hasDomain: (domain: string) => [...inputs.values()].some((item) => item.domain === domain),
  };
  const declared: Analysis[] = [];
  for (const raw of (analyses as unknown[] | undefined) ?? []) {
    const analysis = parseAnalysis(raw, info, free);
    if (typeof analysis === 'string') return fail('INVALID_PARAMETERS', analysis);
    if (declared.some((item) => JSON.stringify(item) === JSON.stringify(analysis))) return fail('INVALID_PARAMETERS', 'an analysis asked for twice');
    declared.push(analysis);
  }

  return {
    ok: true,
    spec: {
      inputs: [...inputs.values()], features: parsed,
      minimumEvents: (minimumEvents as number | undefined) ?? null, minimumCycles: (minimumCycles as number | undefined) ?? null,
      episodeFreeDays: free, recordedWithinDays: (recordedWithinDays as number | undefined) ?? null, analyses: declared,
    },
  };
}
