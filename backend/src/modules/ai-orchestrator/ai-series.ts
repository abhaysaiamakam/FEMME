import type { AiCategory } from '../../generated/prisma/client.js';
import type { Observation, SourceRef, Span, TimePoint } from '../cross-condition/dataset.types.js';
import { dataText, timeText, type AiFact } from './ai-facts.js';

/** Engineering limits (amendment 1, D18). */
export const SERIES_WINDOW_DAYS = 730;
export const MAX_SERIES = 8;
export const MIN_SERIES_RESULTS = 2;
/** Two recorded periods further apart than this are not one cycle: a gap in what she recorded. */
export const MAX_CYCLE_GAP_DAYS = 100;

interface Point {
  value: number;
  /** A sortable moment: the instant, or the day, month or year as recorded. */
  at: string;
  day: string;
  ref: SourceRef;
  unit: string;
  printedRange: string | null;
}

const num = (text: string | null | undefined): number | null => {
  if (text === null || text === undefined || text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
};

/** A number as short text without exponent or trailing zeros. */
export function numberText(value: number): string {
  const rounded = Math.round(value * 10_000) / 10_000;
  return rounded.toFixed(4).replace(/\.?0+$/, '') || '0';
}
const signed = (value: number) => (value > 0 ? `+${numberText(value)}` : numberText(value));

const sortKey = (point: TimePoint | null | undefined): string | null => (!point ? null : point.precision === 'DATETIME' ? point.instant ?? point.day ?? null : timeText(point));

interface Group {
  title: string;
  category: AiCategory;
  domain: string;
  kind: string;
  unit: string;
  points: Point[];
  /** Results of the same test or measurement in another unit that cannot be compared with these. */
  otherUnit: number;
  provenance: Observation['provenance'];
}

function groupObservations(observations: readonly Observation[]): Group[] {
  const groups = new Map<string, Group>();
  const counted = new Map<string, Map<string, number>>();
  for (const item of observations) {
    const category: AiCategory | null = item.domain === 'laboratory-results' ? 'LABS_AND_DOCUMENTS' : item.domain === 'measurements' ? 'MEASUREMENTS' : null;
    if (!category || !item.quantity) continue;
    const at = sortKey(item.time);
    const day = timeText(item.time);
    const value = item.quantity.canonical ? num(item.quantity.canonical.value) : num(item.quantity.original.value);
    if (at === null || day === null || value === null) continue;
    const unit = item.quantity.canonical ? item.quantity.canonical.unit : item.quantity.original.unit ?? '';
    const subject = item.code ? `${item.code.vocabulary}:${item.code.code}` : `name:${item.label.toLowerCase()}`;
    const key = `${item.domain}|${item.kind}|${subject}`;
    counted.set(key, (counted.get(key) ?? new Map()).set(unit, ((counted.get(key) ?? new Map()).get(unit) ?? 0) + 1));
    const groupKey = `${key}|${unit}`;
    const group = groups.get(groupKey) ?? { title: dataText(item.label), category, domain: item.domain, kind: item.kind, unit, points: [], otherUnit: 0, provenance: item.provenance };
    group.points.push({ value, at, day, ref: item.source, unit, printedRange: item.quantity.printedRange ?? null });
    groups.set(groupKey, group);
  }
  // results of the same subject in another unit are never mixed in; they are counted and said
  for (const [groupKey, group] of groups) {
    const key = groupKey.slice(0, groupKey.lastIndexOf('|'));
    const total = [...(counted.get(key)?.values() ?? [])].reduce((a, b) => a + b, 0);
    group.otherUnit = total - group.points.length;
  }
  return [...groups.values()];
}

function cycleLengths(spans: readonly Span[]): Group | null {
  const starts = spans
    .filter((span) => span.domain === 'cycles' && span.start?.precision === 'DAY' && span.start.day)
    .map((span) => ({ day: span.start!.day!, ref: span.source, provenance: span.provenance }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.ref.id.localeCompare(b.ref.id));
  // two records on one day give a length of nought, which is not a cycle
  const unique = starts;
  const points: Point[] = [];
  for (let i = 1; i < unique.length; i += 1) {
    const length = (Date.parse(`${unique[i].day}T00:00:00Z`) - Date.parse(`${unique[i - 1].day}T00:00:00Z`)) / 86_400_000;
    if (length > 0 && length <= MAX_CYCLE_GAP_DAYS) points.push({ value: length, at: unique[i].day, day: unique[i].day, ref: unique[i].ref, unit: 'days', printedRange: null });
  }
  return points.length === 0 ? null : { title: 'Cycle length', category: 'REPRODUCTIVE', domain: 'cycles', kind: 'cycle-length', unit: 'days', points, otherUnit: 0, provenance: unique[unique.length - 1].provenance };
}

/**
 * Descriptive series over many records (M13.2 amendment 1, D18): for a laboratory test, a type of measurement, or her cycle length, how
 * many values there are, the first and the latest, the previous one, the difference, the lowest and the highest. **Arithmetic and
 * nothing else**: no range, no threshold, no word that says whether a value or a change is good or bad. Only records of kinds in use;
 * results in different units are never mixed; at most {@link MAX_SERIES}, those the question names first.
 */
export function seriesFacts(input: { observations: readonly Observation[]; spans: readonly Span[]; used: ReadonlySet<AiCategory>; question: string }): Array<Omit<AiFact, 'token'>> {
  const groups = groupObservations(input.observations).filter((group) => input.used.has(group.category));
  const cycles = input.used.has('REPRODUCTIVE') ? cycleLengths(input.spans) : null;
  if (cycles) groups.push(cycles);
  const asked = input.question.toLowerCase();
  // a series is "named" when a word of its title is in the question (TSH, ferritin) or a word of the question is part of its title
  const askedWords = asked.split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
  const named = (group: Group) => {
    const title = group.title.toLowerCase();
    return title.split(/[^a-z0-9]+/).some((word) => word.length >= 3 && asked.includes(word)) || askedWords.some((word) => title.includes(word));
  };
  const chosen = groups
    .filter((group) => group.points.length >= MIN_SERIES_RESULTS)
    .sort((a, b) => Number(named(b)) - Number(named(a)) || b.points.length - a.points.length || a.title.localeCompare(b.title) || a.unit.localeCompare(b.unit))
    .slice(0, MAX_SERIES);

  return chosen.map((group) => {
    const points = [...group.points].sort((a, b) => a.at.localeCompare(b.at) || a.ref.id.localeCompare(b.ref.id));
    const first = points[0];
    const latest = points[points.length - 1];
    const previous = points[points.length - 2];
    const values = points.map((point) => point.value);
    const unit = group.unit ? ` (${dataText(group.unit)})` : '';
    const parts = [
      `${points.length} values from ${first.day} to ${latest.day}`,
    ];
    const body = [`first ${numberText(first.value)}`, `latest ${numberText(latest.value)}`, `previous ${numberText(previous.value)}`, `difference ${signed(latest.value - previous.value)}`, `lowest ${numberText(Math.min(...values))}`, `highest ${numberText(Math.max(...values))}`];
    const extra = [
      ...(latest.printedRange ? [`latest printed range ${dataText(latest.printedRange)}`] : []),
      ...(group.otherUnit > 0 ? [`${group.otherUnit} results in another unit were not compared`] : []),
    ];
    return {
      category: group.category,
      origin: 'SERIES' as const,
      rank: 1 as const,
      domain: group.domain,
      kind: group.kind,
      text: `Series: '${group.title}'${unit}, ${parts.join('')}: ${body.join(', ')}${extra.length ? `; ${extra.join('; ')}` : ''} (descriptive: not an interpretation)`,
      when: latest.day,
      ref: latest.ref,
      alsoRefs: [first.ref],
      provenance: group.provenance,
      flags: [],
    };
  });
}
