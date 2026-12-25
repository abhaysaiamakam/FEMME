import { FREE_TEXT_COLUMNS, MAX_OBSERVATIONS, DATASET_CONTRACT, DAY_PATTERN } from './cross-condition.constants.js';
import { READABLE_DOMAINS } from './domain-registry.js';
import { dayInterval } from './time-alignment.js';
import { DOMAIN_STATUSES, EXCLUSION_REASONS, OBSERVATION_FLAGS, TIME_PRECISIONS, type CxiDataset, type TimePoint } from './dataset.types.js';

/**
 * The checks every dataset must pass (contract `cxi-dataset/1`). Returns the problems found, empty when the dataset is
 * sound. Used by the tests of every stage and by the layer before it hands a dataset on, so a bug in normalisation or
 * alignment cannot produce a dataset that says more than its records do.
 */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const HEX64 = /^[0-9a-f]{64}$/;
const FORBIDDEN_KEYS = new Set<string>(FREE_TEXT_COLUMNS);
const MAX_LABEL = 200;
const STATE_DOMAINS: ReadonlySet<string> = new Set(READABLE_DOMAINS.filter((domain) => domain.kind === 'STATE').map((domain) => domain.key));

function timeProblems(where: string, time: TimePoint | null, allowNull: boolean): string[] {
  if (time === null) return allowNull ? [] : [`${where}: no time`];
  const out: string[] = [];
  if (!(TIME_PRECISIONS as readonly string[]).includes(time.precision)) return [`${where}: unknown precision ${String(time.precision)}`];
  const has = { instant: time.instant !== undefined, day: time.day !== undefined, month: time.month !== undefined, year: time.year !== undefined, zone: time.zone !== undefined };
  const expected: Record<string, Partial<typeof has>> = {
    DATETIME: { instant: true, day: true, month: false, year: false, zone: true },
    DAY: { instant: false, day: true, month: false, year: false, zone: false },
    MONTH: { instant: false, day: false, month: true, year: false, zone: false },
    YEAR: { instant: false, day: false, month: false, year: true, zone: false },
  };
  for (const [part, want] of Object.entries(expected[time.precision])) {
    if (has[part as keyof typeof has] !== want) out.push(`${where}: a ${time.precision} time ${want ? 'must' : 'must not'} have ${part}`);
  }
  if (time.instant !== undefined && !INSTANT.test(time.instant)) out.push(`${where}: malformed instant`);
  if (time.day !== undefined && !DAY_PATTERN.test(time.day)) out.push(`${where}: malformed day`);
  if (time.month !== undefined && !MONTH.test(time.month)) out.push(`${where}: malformed month`);
  if (time.year !== undefined && !(Number.isInteger(time.year) && time.year >= 1900 && time.year <= 2200)) out.push(`${where}: malformed year`);
  return out;
}

function keysProblems(where: string, value: unknown, depth = 0): string[] {
  if (depth > 8 || value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap((item) => keysProblems(where, item, depth + 1));
  return Object.entries(value).flatMap(([key, child]) => (FORBIDDEN_KEYS.has(key) ? [`${where}: a free-text key "${key}"`] : keysProblems(where, child, depth + 1)));
}

/** The first and last day a time covers, only for a check; a time that is malformed has none (it is reported elsewhere). */
function dayCover(time: TimePoint): { first: string; last: string } | null {
  try {
    return dayInterval(time);
  } catch {
    return null;
  }
}

export function datasetProblems(dataset: CxiDataset): string[] {
  const out: string[] = [];
  const { header, quality } = dataset;
  if (header.contract !== DATASET_CONTRACT) out.push(`header: contract is ${header.contract}`);
  if (header.layerVersion !== header.versions.layer) out.push('header: layer version differs from versions.layer');
  if (!DAY_PATTERN.test(header.window.from) || !DAY_PATTERN.test(header.window.to) || header.window.from > header.window.to) out.push('header: malformed window');
  if (!DAY_PATTERN.test(header.evaluationDate)) out.push('header: malformed evaluation date');
  if (header.fingerprint !== null && !HEX64.test(header.fingerprint)) out.push('header: malformed fingerprint');
  if (dataset.observations.length + dataset.spans.length > MAX_OBSERVATIONS) out.push('dataset: over the observation limit without being cut');

  const reported = new Set(quality.domains.map((domain) => domain.domain));
  if (reported.size !== quality.domains.length) out.push('quality: a domain is reported twice');
  for (const domain of quality.domains) {
    if (!(DOMAIN_STATUSES as readonly string[]).includes(domain.status)) out.push(`quality ${domain.domain}: unknown status`);
    if (domain.status !== 'READ' && (domain.read !== 0 || domain.kept !== 0)) out.push(`quality ${domain.domain}: a domain that was not read has records`);
    if (domain.status !== 'NOT_IN_VERSION_1' && domain.table === null) out.push(`quality ${domain.domain}: no table`);
    if (domain.status === 'NOT_IN_VERSION_1' && domain.table !== null) out.push(`quality ${domain.domain}: a withheld domain names a table`);
    if (domain.kept > domain.read) out.push(`quality ${domain.domain}: kept more than was read`);
    const excluded = Object.entries(domain.excluded);
    for (const [reason, count] of excluded) {
      if (!(EXCLUSION_REASONS as readonly string[]).includes(reason)) out.push(`quality ${domain.domain}: unknown exclusion ${reason}`);
      if (!Number.isInteger(count) || (count as number) < 1) out.push(`quality ${domain.domain}: a zero or fractional exclusion count`);
    }
    if (domain.status === 'READ' && domain.kept + excluded.reduce((sum, [, count]) => sum + (count as number), 0) !== domain.read) out.push(`quality ${domain.domain}: read is not kept plus excluded`);
  }

  const effective = quality.effectiveWindow;
  if (!effective || !DAY_PATTERN.test(effective.from) || !DAY_PATTERN.test(effective.to)) out.push('quality: malformed effective window');
  else {
    if (effective.to !== header.window.to || effective.from < header.window.from || effective.from > effective.to) out.push('quality: the effective window is not inside the requested one');
    if (!quality.truncated && effective.from !== header.window.from) out.push('quality: a window cut without saying it was truncated');
  }
  const counted = new Map<string, number>();
  for (const entry of [...dataset.observations, ...dataset.spans]) counted.set(entry.domain, (counted.get(entry.domain) ?? 0) + 1);
  let unusable = 0;
  let anyCut = false;
  for (const domain of quality.domains.filter((item) => item.status === 'READ')) {
    const placed = quality.placement?.[domain.domain];
    if (!placed) {
      // an extraction that has not been aligned yet has no placement and no entries
      if (dataset.observations.length + dataset.spans.length > 0) out.push(`quality ${domain.domain}: no placement`);
      continue;
    }
    if (placed.included + placed.outsideWindow + placed.unusableDate + placed.cutByLimit !== domain.kept) out.push(`quality ${domain.domain}: placement does not add up to what was kept`);
    if (placed.included !== (counted.get(domain.domain) ?? 0)) out.push(`quality ${domain.domain}: included does not match the entries`);
    unusable += placed.unusableDate;
    anyCut ||= placed.cutByLimit > 0;
  }
  if (quality.unusableDates !== unusable && Object.keys(quality.placement ?? {}).length > 0) out.push('quality: unusableDates is not the sum of the domains');
  if (anyCut && !quality.truncated) out.push('quality: records were cut by the limit without saying it was truncated');
  if (quality.truncated && !anyCut) out.push('quality: truncated with nothing cut');

  for (const [index, entry] of [...dataset.observations.map((item) => ({ ...item, kindOf: 'observation' })), ...dataset.spans.map((item) => ({ ...item, kindOf: 'span' }))].entries()) {
    const where = `${entry.kindOf} ${index}`;
    if (!reported.has(entry.domain)) out.push(`${where}: domain ${entry.domain} is not in the quality block`);
    else if (quality.domains.find((domain) => domain.domain === entry.domain)!.status !== 'READ') out.push(`${where}: from a domain that was not read`);
    if (typeof entry.label !== 'string' || entry.label.length === 0 || entry.label.length > MAX_LABEL) out.push(`${where}: label missing or too long`);
    if (!entry.source?.table || !entry.source?.id) out.push(`${where}: no source record`);
    if (!entry.provenance?.source || !entry.provenance?.verification || !entry.provenance?.inputChannel) out.push(`${where}: no provenance`);
    for (const flag of entry.flags) if (!(OBSERVATION_FLAGS as readonly string[]).includes(flag)) out.push(`${where}: unknown flag ${String(flag)}`);
    if (new Set(entry.flags).size !== entry.flags.length) out.push(`${where}: a flag repeated`);
    out.push(...keysProblems(where, entry));
    if (entry.kindOf === 'observation') {
      const observation = entry as unknown as CxiDataset['observations'][number];
      if (observation.time === null && !STATE_DOMAINS.has(observation.domain)) out.push(`${where}: an event with no time`);
      else if (observation.time !== null) {
        out.push(...timeProblems(where, observation.time, false));
        if (!STATE_DOMAINS.has(observation.domain) && effective && DAY_PATTERN.test(effective.from)) {
          const covered = dayCover(observation.time);
          if (covered && (covered.last < effective.from || covered.first > effective.to)) out.push(`${where}: placed outside the window`);
        }
      }
      if (observation.ended !== undefined) out.push(...timeProblems(`${where} end`, observation.ended, false));
      if (observation.code && !observation.code.code) out.push(`${where}: a code without a code`);
      if (observation.quantity) {
        const { original, canonical } = observation.quantity;
        if (!/^-?\d+(\.\d+)?$/.test(original.value)) out.push(`${where}: original value is not a plain decimal`);
        if (canonical && !/^-?\d+(\.\d+)?$/.test(canonical.value)) out.push(`${where}: canonical value is not a plain decimal`);
        if (canonical === null && !observation.flags.some((flag) => flag === 'UNIT_NOT_CONVERTIBLE' || flag === 'UNIT_UNKNOWN')) out.push(`${where}: no canonical value and no flag saying why`);
      }
    } else {
      const span = entry as unknown as CxiDataset['spans'][number];
      out.push(...timeProblems(`${where} start`, span.start, true), ...timeProblems(`${where} end`, span.end, true));
      const open = span.flags.includes('OPEN_ENDED');
      const unrecorded = span.flags.includes('END_NOT_RECORDED');
      if (span.end === null && open === unrecorded) out.push(`${where}: no end and not flagged exactly one of open-ended or end not recorded`);
      if (span.end !== null && (open || unrecorded)) out.push(`${where}: flagged as without an end but has one`);
      if ((span.start === null) !== span.flags.includes('START_NOT_RECORDED')) out.push(`${where}: start and its flag disagree`);
      if (span.start === null && span.end === null && !open) out.push(`${where}: a span with neither start nor end that is not ongoing`);
    }
  }
  return out;
}
