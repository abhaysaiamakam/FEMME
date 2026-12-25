/**
 * Possible-duplicate rules, version 1 (M2.4, plan §3.2, HDF-050). Pure: no clock, no database.
 *
 * A match is a data-quality heuristic and **never proof**: it carries no score and no preferred record, and nothing is
 * done with it here. Except for periods, a pair is not offered when both records give a value for the same detail and
 * the values differ. A date known only to the month or year never matches on time. The numbers below are adjustable
 * data-quality settings, not clinical rules.
 */
export const DUPLICATE_TYPES = [
  'PERIOD', 'SYMPTOM', 'MEASUREMENT', 'LABORATORY_RESULT', 'SLEEP', 'ACTIVITY', 'CYCLE_OBSERVATION', 'MEDICATION', 'CONDITION', 'ALLERGY', 'HEALTH_EVENT',
] as const;
export type DuplicateType = (typeof DUPLICATE_TYPES)[number];

export const DUPLICATE_RULES_VERSION = 1;
export const DUPLICATE_SETTINGS = { periodStartGapDays: 7, measurementMinutes: 10, symptomMinutes: 10, activityStartMinutes: 15 } as const;

export const DUPLICATE_RULES: Record<DuplicateType, { name: string; table: string }> = {
  PERIOD: { name: 'PERIODS_OVERLAP_OR_START_CLOSE', table: 'CycleRecord' },
  SYMPTOM: { name: 'SAME_SYMPTOM_SAME_DAY', table: 'SymptomEntry' },
  MEASUREMENT: { name: 'EQUAL_READING_CLOSE_IN_TIME', table: 'Measurement' },
  LABORATORY_RESULT: { name: 'SAME_TEST_DAY_AND_VALUE', table: 'LaboratoryResult' },
  SLEEP: { name: 'SLEEP_TIMES_OVERLAP', table: 'SleepEntry' },
  ACTIVITY: { name: 'SAME_ACTIVITY_START_CLOSE', table: 'ActivityEntry' },
  CYCLE_OBSERVATION: { name: 'SAME_OBSERVATION_SAME_DAY', table: 'ReproductiveObservation' },
  MEDICATION: { name: 'SAME_MEDICINE_USE_OVERLAPS', table: 'Medication' },
  CONDITION: { name: 'SAME_CONDITION', table: 'MedicalCondition' },
  ALLERGY: { name: 'SAME_ALLERGY_SUBSTANCE', table: 'Allergy' },
  HEALTH_EVENT: { name: 'SAME_EVENT_SAME_DAY', table: 'HealthEvent' },
};

/** Every other health-record table, with why version 1 does not check it (a test requires one entry or the other). */
export const NOT_CHECKED: Record<string, string> = {
  FoodEntry: 'repeats are normal; reviewed when a real import exists (HDF-069)',
  HydrationEntry: 'repeats are normal; reviewed when a real import exists (HDF-069)',
  MedicationDoseLog: 'scheduled doses are unique already; unscheduled repeats reviewed later (HDF-069)',
  MedicalDocument: 'needs file comparison, not record comparison (HDF-069)',
  WellbeingCheckIn: 'repeated feelings are real; excluded',
  JournalEntry: 'private text; excluded',
  BleedingDay: 'one per day already',
  PeriodsStoppedStatement: 'one statement per woman',
  NoHormonalMedicinesStatement: 'one statement per woman',
  PmddDay: 'one per day already',
  TryingPeriod: 'one per start day already',
  PregnancyPhoto: 'the same photograph is refused in one pregnancy by its checksum (M12.2)',
  PregnancyBodyChange: 'her own notes; several on one day are normal (M12.2)',
  Appointment: 'several visits on one day are normal (H3)',
  MovementSession: 'her own timed sessions; several a day are normal (H3)',
  Contraction: 'her own timed contractions; many close together are the point (H3)',
  FeedingEntry: 'her own feeds; several in a day, even at the same time, are normal (H3)',
  AppointmentNote: 'her own notes; several on one visit, even with the same words, are hers to remove (H4)',
  PlanItem: 'her own list lines; repeats are hers to remove (H3)',
  PregnancyMilestone: 'her own notes; several on one day are normal (M12.2)',
  PregnancyDating: 'several bases per pregnancy are expected; she chooses (M12.2)',
  LifeStageEntry: 'one per position already, and a repeat of the same stage is refused',
  PregnancyTest: 'one per day already',
  AttemptDay: 'one per day already',
  MigraineEpisode: 'one per headache already',
  SkinHairDetail: 'one per symptom already',
  PainDetail: 'one per pain record already',
  PainDetailMedicine: 'one per dose already',
  MigraineEpisodeMedicine: 'one per dose already',
  HealthProfile: 'one current record she edits',
  LifestyleProfile: 'one current record she edits',
  ReproductiveHistory: 'one current record she edits',
  ProfileSectionAssertion: 'one current statement per section',
  CyclePrediction: 'calculated by the system, never entered by her',
  // Amendment A2: lists and attached records, reviewed with the others under HDF-069.
  Pregnancy: 'list entry not covered by version 1; reviewed later (HDF-069)',
  ContraceptionPeriod: 'list entry not covered by version 1; reviewed later (HDF-069)',
  FamilyHistoryEntry: 'list entry not covered by version 1; reviewed later (HDF-069)',
  HealthGoal: 'list entry not covered by version 1; reviewed later (HDF-069)',
  MedicationSchedule: 'attached to a medication; not covered by version 1; reviewed later (HDF-069)',
  MedicationReaction: 'attached to a medication; not covered by version 1; reviewed later (HDF-069)',
};

/** A date as the rules see it: the single calendar day it stands for and, when known, the exact moment. */
export interface When {
  /** Days since 1970-01-01, or null when the date is not one day. */
  day: number | null;
  /** Epoch milliseconds, only for an exact time. */
  instant: number | null;
}

export type Detail = string | null;

export interface MatchItem {
  id: string;
  /** Records are only compared when they share a grouping key. */
  keys: readonly string[];
  /** A span that contains every record this one could match; `matches` then decides. */
  from: number;
  to: number;
  /** Compared by the common rule: a value on both sides that differs means "not offered". */
  details: Readonly<Record<string, Detail>>;
  /** What the type's own rule reads. */
  facts: Record<string, unknown>;
}

export const text = (value: string | null | undefined): Detail => {
  const cleaned = value?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  return cleaned ? cleaned : null;
};

const differing = (a: Readonly<Record<string, Detail>>, b: Readonly<Record<string, Detail>>) =>
  Object.keys(a).some((name) => a[name] !== null && b[name] !== null && b[name] !== undefined && a[name] !== b[name]);

const MINUTE = 60_000;
const apart = (a: number, b: number, minutes: number) => Math.abs(a - b) > minutes * MINUTE;

/** The type's own condition, beyond sharing a key, overlapping spans and having no differing detail. */
const OWN_RULE: Record<DuplicateType, (a: MatchItem, b: MatchItem) => boolean> = {
  // The span already says "ranges overlap or starts at most the gap apart".
  PERIOD: () => true,
  SYMPTOM: (a, b) => {
    const [x, y] = [a.facts.start as When, b.facts.start as When];
    if (x.day === null || x.day !== y.day) return false;
    return x.instant === null || y.instant === null || !apart(x.instant, y.instant, DUPLICATE_SETTINGS.symptomMinutes);
  },
  // The grouping key already says "same type and exactly equal value".
  MEASUREMENT: (a, b) => {
    const [x, y] = [a.facts.at as When, b.facts.at as When];
    if (x.instant !== null && y.instant !== null) return !apart(x.instant, y.instant, DUPLICATE_SETTINGS.measurementMinutes);
    return x.day !== null && x.day === y.day;
  },
  LABORATORY_RESULT: (a, b) => {
    const [x, y] = [a.facts, b.facts];
    const sameTest = x.code !== null && y.code !== null ? x.code === y.code : x.name === y.name;
    const [p, q] = [x.collected as When, y.collected as When];
    if (!sameTest || p.day === null || p.day !== q.day) return false;
    if (p.instant !== null && q.instant !== null && p.instant !== q.instant) return false;
    // "same value and unit": both state one, and it is the same; a result with no value matches nothing.
    return x.value !== null && x.value === y.value && x.unit === y.unit;
  },
  SLEEP: (a, b) => a.from < b.to && b.from < a.to,
  ACTIVITY: (a, b) => !apart(a.from, b.from, DUPLICATE_SETTINGS.activityStartMinutes),
  // The grouping key already says "same type and value".
  CYCLE_OBSERVATION: (a, b) => a.from === b.from,
  MEDICATION: (a, b) => a.from <= b.to && b.from <= a.to,
  CONDITION: (a, b) => {
    const [x, y] = [a.facts, b.facts];
    if (x.code !== null && y.code !== null ? x.code !== y.code : x.name !== y.name) return false;
    // Only a certain separation counts: one resolved before the other was diagnosed.
    const after = (later: MatchItem, earlier: MatchItem) => (later.facts.diagnosedAfter as (other: MatchItem) => boolean)(earlier);
    return !after(a, b) && !after(b, a);
  },
  ALLERGY: (a, b) => (a.facts.code !== null && b.facts.code !== null ? a.facts.code === b.facts.code : a.facts.name === b.facts.name),
  HEALTH_EVENT: (a, b) => {
    const [x, y] = [a.facts.at as When, b.facts.at as When];
    return x.day !== null && x.day === y.day && (x.instant === null || y.instant === null || x.instant === y.instant);
  },
};

export function isPossibleDuplicate(type: DuplicateType, a: MatchItem, b: MatchItem): boolean {
  if (a.id === b.id || !a.keys.some((key) => b.keys.includes(key))) return false;
  if (a.from > b.to || b.from > a.to) return false;
  if (type !== 'PERIOD' && differing(a.details, b.details)) return false;
  return OWN_RULE[type](a, b);
}

/** Each record is compared with at most this many later records of its group; more is reported as truncated. */
export const MAX_COMPARISONS = 50;

export interface Pair {
  first: MatchItem;
  second: MatchItem;
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Walks every possible duplicate. A pair that shares two grouping keys is visited twice. True when truncated. */
function walkPairs(type: DuplicateType, items: readonly MatchItem[], visit: (first: MatchItem, second: MatchItem, latest: number) => void): boolean {
  const groups = new Map<string, MatchItem[]>();
  for (const item of items) {
    for (const key of item.keys) {
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }

  let truncated = false;
  for (const group of groups.values()) {
    group.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : byId(a.id, b.id)));
    for (let i = 0; i < group.length; i += 1) {
      let compared = 0;
      for (let j = i + 1; j < group.length && group[j].from <= group[i].to; j += 1) {
        if ((compared += 1) > MAX_COMPARISONS) {
          truncated = true;
          break;
        }
        if (!isPossibleDuplicate(type, group[i], group[j])) continue;
        const inOrder = byId(group[i].id, group[j].id) < 0;
        visit(inOrder ? group[i] : group[j], inOrder ? group[j] : group[i], group[j].from);
      }
    }
  }
  return truncated;
}

/** Where a pair stands in the list: newest first, then by ids. */
interface Place {
  latest: number;
  first: string;
  second: string;
}
const byPlace = (a: Place, b: Place) => (a.latest !== b.latest ? (a.latest > b.latest ? -1 : 1) : byId(a.first, b.first) || byId(a.second, b.second));

/** All possible duplicates among one subject's records of one type, newest first, in a stable order. */
export function findPairs(type: DuplicateType, items: readonly MatchItem[]): { pairs: Pair[]; truncated: boolean } {
  const found = new Map<string, Pair>();
  const truncated = walkPairs(type, items, (first, second) => {
    found.set(`${first.id}~${second.id}`, { first, second });
  });
  const place = (pair: Pair): Place => ({ latest: Math.max(pair.first.from, pair.second.from), first: pair.first.id, second: pair.second.id });
  const pairs = [...found.values()].sort((a, b) => byPlace(place(a), place(b)));
  return { pairs, truncated };
}

export interface PairPage {
  pairs: Pair[];
  more: boolean;
  truncated: boolean;
  /** False when a cursor was given that names no pair. */
  cursorFound: boolean;
}

/**
 * One page of `findPairs`, filtered by `isOpen`, without building or sorting the whole list: a very repetitive history
 * has hundreds of thousands of pairs. The cursor is the pair "firstId~secondId" the previous page ended with; it is
 * looked up among all pairs, open or not.
 */
export function pagePairs(type: DuplicateType, items: readonly MatchItem[], options: { limit: number; cursor?: string; isOpen: (pair: Pair) => boolean }): PairPage {
  const { limit, cursor, isOpen } = options;
  let after: Place | null = null;
  if (cursor !== undefined) {
    const [first, second] = cursor.split('~');
    const [a, b] = [items.find((item) => item.id === first), items.find((item) => item.id === second)];
    if (a && b) after = { latest: Math.max(a.from, b.from), first, second };
  }

  // The best `limit + 1` open pairs after the cursor, kept in order.
  const best: Array<Pair & { place: Place }> = [];
  let cursorFound = cursor === undefined;
  const truncated = walkPairs(type, items, (first, second, latest) => {
    const place = { latest, first: first.id, second: second.id };
    if (after) {
      const side = byPlace(place, after);
      if (side === 0) cursorFound = true;
      if (side <= 0) return;
    } else if (cursor !== undefined) return;
    if (best.length > limit && byPlace(place, best[limit].place) >= 0) return;
    let at = best.length;
    while (at > 0 && byPlace(place, best[at - 1].place) < 0) at -= 1;
    // visited before through another key, or not open
    if ((at > 0 && byPlace(place, best[at - 1].place) === 0) || !isOpen({ first, second })) return;
    best.splice(at, 0, { first, second, place });
    if (best.length > limit + 1) best.pop();
  });

  return { pairs: best.slice(0, limit).map(({ first, second }) => ({ first, second })), more: best.length > limit, truncated, cursorFound };
}
