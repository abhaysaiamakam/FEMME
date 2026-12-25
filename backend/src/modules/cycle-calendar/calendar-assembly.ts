/**
 * The calendar's pure assembly (M7.3 stage D, REP-042, REP-045): recorded periods and observations, current
 * estimates, stale estimates and a phase label per day, from plain data. No clock, no database, no randomness.
 *
 * What it guarantees, and tests prove:
 * - recorded and estimated entries are different types with their own label codes, so a client cannot render one as
 *   the other by accident;
 * - an estimate appears on the calendar only while the finding behind it is current; a stale one is listed as stale,
 *   with no date, and is never placed in the future;
 * - a phase is `MENSTRUAL` only on recorded period days (a fact); `FOLLICULAR`, `OVULATORY` and `LUTEAL` exist only
 *   between a recorded period and the next estimated one, for the latest recorded cycle, while a current ovulation
 *   estimate and a current next-period estimate exist; every other day is `UNKNOWN` with a reason code;
 * - **no phase is ever inferred from a fixed cycle day**: nothing here encodes how long any phase lasts;
 * - an ongoing pregnancy suppresses every estimate and every estimated phase (DD-016 interim, still open).
 *
 * M7.4 adds her symptoms and check-ins as recorded entries (codes and ratings only, **never her words**) and the cycle
 * day of each date (cycle-day.ts). It shows records beside days: nothing here compares, counts or finds a pattern.
 */

import { cycleDayCounter, type CycleDay, type RecordedStart } from './cycle-day.js';

export const PHASE_MAPPING_VERSION = 'cycle-phase-mapping-1.0.0';
export const MAX_CALENDAR_DAYS = 366;
export const DISCLAIMERS = ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'] as const;

export type EstimateType = 'NEXT_PERIOD' | 'OVULATION' | 'FERTILE_WINDOW_START' | 'FERTILE_WINDOW_END';

export interface PeriodSpan {
  recordId: string;
  start: string;
  end: string | null;
}

export interface ObservationItem {
  id: string;
  type: string;
  valueCode: string | null;
  observedOn: string;
}

/** A symptom on the days it was recorded for: `lastDay` equals `firstDay` unless an end day was recorded. */
export interface SymptomItem {
  id: string;
  firstDay: string;
  lastDay: string;
  termCode: string | null;
  termDisplay: string | null;
  severity: string | null;
  painScore: number | null;
  painLocations: string[];
}

/** Her bleeding on one day: shown as recorded; it changes no period, phase or cycle day. */
export interface BleedingItem {
  id: string;
  day: string;
  intensity: string;
}

export interface CheckInItem {
  id: string;
  day: string;
  kind: string;
  rating: number | null;
  stressLevel: string | null;
}

/** Which recorded lists were cut because the window holds more than the calendar returns. */
export interface Truncation {
  observations: boolean;
  symptoms: boolean;
  checkIns: boolean;
}

export interface EstimateRow {
  type: EstimateType;
  date: string;
  lower: string | null;
  upper: string | null;
  findingId: string;
  findingStatus: 'CURRENT' | 'STALE';
  engineVersion: string | null;
  staleSince: string | null;
}

export interface CalendarInput {
  from: string;
  to: string;
  today: string;
  periods: PeriodSpan[];
  /** The record of the latest recorded period overall (not only within the window). */
  latestPeriodRecordId: string | null;
  observations: ObservationItem[];
  estimates: EstimateRow[];
  pregnancyOngoing: boolean;
  symptoms?: SymptomItem[];
  checkIns?: CheckInItem[];
  bleeding?: BleedingItem[];
  /** Every recorded period start of hers, for the cycle day; the window's periods when not given. */
  periodStarts?: RecordedStart[];
  truncated?: Truncation;
}

export type PhaseLabel = 'MENSTRUAL' | 'FOLLICULAR' | 'OVULATORY' | 'LUTEAL' | 'UNKNOWN';
export type PhaseReason =
  | 'BEFORE_FIRST_RECORDED_PERIOD' | 'PERIOD_END_NOT_RECORDED' | 'PREGNANCY_ONGOING' | 'NO_OVULATION_ESTIMATE_FOR_CYCLE'
  | 'NO_CURRENT_OVULATION_ESTIMATE' | 'ESTIMATE_INCONSISTENT_WITH_RECORDS' | 'NO_NEXT_PERIOD_ESTIMATE' | 'BEYOND_ESTIMATED_NEXT_PERIOD';

export interface RecordedEntry {
  kind: 'RECORDED';
  labelCode: 'RECORDED_PERIOD' | 'RECORDED_OBSERVATION' | 'RECORDED_SYMPTOM' | 'RECORDED_CHECK_IN' | 'RECORDED_BLEEDING';
  recordId: string;
  type?: string;
  valueCode?: string | null;
  dayOfPeriod?: number;
  /** Symptom: its place in the recorded span, from 1. */
  dayOfEntry?: number;
  termCode?: string | null;
  termDisplay?: string | null;
  severity?: string | null;
  painScore?: number | null;
  painLocations?: string[];
  /** Check-in: what it is about and her answer. */
  checkInKind?: string;
  rating?: number | null;
  stressLevel?: string | null;
  /** Daily bleeding: how heavy she said it was. */
  intensity?: string;
}

export interface EstimatedEntry {
  kind: 'ESTIMATED';
  labelCode: 'ESTIMATED_PERIOD' | 'ESTIMATED_OVULATION' | 'ESTIMATED_FERTILE_WINDOW';
  type: 'NEXT_PERIOD' | 'OVULATION' | 'FERTILE_WINDOW';
  position: 'ESTIMATE' | 'BAND' | 'WINDOW';
  findingId: string;
  methodVersion: string | null;
  current: true;
  disclaimers: readonly string[];
}

export interface DayPhase {
  label: PhaseLabel;
  labelCode: string;
  basis: 'RECORDED' | 'ESTIMATED' | null;
  reason: PhaseReason | null;
  findingId: string | null;
  methodVersion: string | null;
  current: true | null;
}

export interface CalendarDay {
  date: string;
  isToday: boolean;
  recorded: RecordedEntry[];
  estimated: EstimatedEntry[];
  phase: DayPhase;
  cycleDay: CycleDay;
}

export interface CalendarOutput {
  from: string;
  to: string;
  today: string;
  estimatesSuppressed: 'PREGNANCY_ONGOING' | null;
  days: CalendarDay[];
  truncated: Truncation;
  staleEstimates: Array<{ type: EstimateType; findingId: string; staleSince: string | null }>;
}

const DAY = 86_400_000;
const toNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const toDate = (value: number): string => new Date(value).toISOString().slice(0, 10);

/** Every calendar date from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let value = toNumber(from); value <= toNumber(to); value += DAY) out.push(toDate(value));
  return out;
}

const unknown = (reason: PhaseReason): DayPhase => ({ label: 'UNKNOWN', labelCode: 'PHASE_UNKNOWN', basis: null, reason, findingId: null, methodVersion: null, current: null });
const estimatedPhase = (label: Exclude<PhaseLabel, 'MENSTRUAL' | 'UNKNOWN'>, finding: EstimateRow): DayPhase => ({
  label, labelCode: `PHASE_${label}_ESTIMATED`, basis: 'ESTIMATED', reason: null, findingId: finding.findingId,
  methodVersion: `${PHASE_MAPPING_VERSION}+${finding.engineVersion ?? 'unknown'}`, current: true,
});

export function assembleCalendar(input: CalendarInput): CalendarOutput {
  const periods = [...input.periods].sort((a, b) => (a.start + a.recordId < b.start + b.recordId ? -1 : 1));
  const suppressed = input.pregnancyOngoing;
  const current = suppressed ? [] : input.estimates.filter((row) => row.findingStatus === 'CURRENT');
  const find = (type: EstimateType) => current.find((row) => row.type === type);
  const next = find('NEXT_PERIOD');
  const ovulation = find('OVULATION');
  const windowStart = find('FERTILE_WINDOW_START');
  const windowEnd = find('FERTILE_WINDOW_END');

  const periodOn = (date: string) => periods.find((span) => span.start <= date && (span.end === null ? date === span.start : date <= span.end));
  const latestStartedOnOrBefore = (date: string) => [...periods].reverse().find((span) => span.start <= date);

  const phaseOn = (date: string): DayPhase => {
    const inPeriod = periodOn(date);
    if (inPeriod) return { label: 'MENSTRUAL', labelCode: 'PHASE_MENSTRUAL_RECORDED', basis: 'RECORDED', reason: null, findingId: null, methodVersion: null, current: null };
    const cycle = latestStartedOnOrBefore(date);
    if (!cycle) return unknown('BEFORE_FIRST_RECORDED_PERIOD');
    if (cycle.end === null) return unknown('PERIOD_END_NOT_RECORDED');
    if (suppressed) return unknown('PREGNANCY_ONGOING');
    if (cycle.recordId !== input.latestPeriodRecordId) return unknown('NO_OVULATION_ESTIMATE_FOR_CYCLE');
    if (!ovulation) return unknown('NO_CURRENT_OVULATION_ESTIMATE');
    if (ovulation.date <= cycle.end) return unknown('ESTIMATE_INCONSISTENT_WITH_RECORDS');
    if (date < ovulation.date) return estimatedPhase('FOLLICULAR', ovulation);
    if (date === ovulation.date) return estimatedPhase('OVULATORY', ovulation);
    if (!next) return unknown('NO_NEXT_PERIOD_ESTIMATE');
    if (next.date <= ovulation.date) return unknown('ESTIMATE_INCONSISTENT_WITH_RECORDS');
    return date < next.date ? estimatedPhase('LUTEAL', ovulation) : unknown('BEYOND_ESTIMATED_NEXT_PERIOD');
  };

  const entry = (type: EstimatedEntry['type'], labelCode: EstimatedEntry['labelCode'], position: EstimatedEntry['position'], row: EstimateRow): EstimatedEntry => ({
    kind: 'ESTIMATED', labelCode, type, position, findingId: row.findingId, methodVersion: row.engineVersion, current: true, disclaimers: DISCLAIMERS,
  });
  const within = (date: string, low: string | null, high: string | null) => low !== null && high !== null && date >= low && date <= high;

  const observationsByDay = new Map<string, ObservationItem[]>();
  for (const item of input.observations) observationsByDay.set(item.observedOn, [...(observationsByDay.get(item.observedOn) ?? []), item]);

  const cycleDayOn = cycleDayCounter(input.periodStarts ?? periods, { today: input.today, pregnancyOngoing: input.pregnancyOngoing });
  const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : 1);
  const symptoms = [...(input.symptoms ?? [])].sort(byId);
  const checkIns = [...(input.checkIns ?? [])].sort(byId);

  const days = datesBetween(input.from, input.to).map((date): CalendarDay => {
    const recorded: RecordedEntry[] = [];
    const span = periodOn(date);
    if (span) recorded.push({ kind: 'RECORDED', labelCode: 'RECORDED_PERIOD', recordId: span.recordId, dayOfPeriod: (toNumber(date) - toNumber(span.start)) / DAY + 1 });
    for (const item of input.bleeding ?? []) {
      if (item.day === date) recorded.push({ kind: 'RECORDED', labelCode: 'RECORDED_BLEEDING', recordId: item.id, intensity: item.intensity });
    }
    for (const item of [...(observationsByDay.get(date) ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      recorded.push({ kind: 'RECORDED', labelCode: 'RECORDED_OBSERVATION', recordId: item.id, type: item.type, valueCode: item.valueCode });
    }
    for (const item of symptoms) {
      if (date < item.firstDay || date > item.lastDay) continue;
      recorded.push({
        kind: 'RECORDED', labelCode: 'RECORDED_SYMPTOM', recordId: item.id, dayOfEntry: (toNumber(date) - toNumber(item.firstDay)) / DAY + 1,
        termCode: item.termCode, termDisplay: item.termDisplay, severity: item.severity, painScore: item.painScore, painLocations: item.painLocations,
      });
    }
    for (const item of checkIns) {
      if (item.day !== date) continue;
      recorded.push({ kind: 'RECORDED', labelCode: 'RECORDED_CHECK_IN', recordId: item.id, checkInKind: item.kind, rating: item.rating, stressLevel: item.stressLevel });
    }
    const estimated: EstimatedEntry[] = [];
    if (next && (date === next.date || within(date, next.lower, next.upper))) estimated.push(entry('NEXT_PERIOD', 'ESTIMATED_PERIOD', date === next.date ? 'ESTIMATE' : 'BAND', next));
    if (ovulation && (date === ovulation.date || within(date, ovulation.lower, ovulation.upper))) estimated.push(entry('OVULATION', 'ESTIMATED_OVULATION', date === ovulation.date ? 'ESTIMATE' : 'BAND', ovulation));
    if (windowStart && windowEnd && windowStart.findingId === windowEnd.findingId && date >= windowStart.date && date <= windowEnd.date) {
      estimated.push(entry('FERTILE_WINDOW', 'ESTIMATED_FERTILE_WINDOW', 'WINDOW', windowStart));
    }
    return { date, isToday: date === input.today, recorded, estimated, phase: phaseOn(date), cycleDay: cycleDayOn(date) };
  });

  const stale = suppressed ? [] : input.estimates.filter((row) => row.findingStatus === 'STALE');
  const seen = new Set<string>();
  const staleEstimates = stale
    .map((row) => ({ type: row.type, findingId: row.findingId, staleSince: row.staleSince }))
    .filter((row) => (seen.has(`${row.findingId}-${row.type}`) ? false : (seen.add(`${row.findingId}-${row.type}`), true)))
    .sort((a, b) => (a.type + a.findingId < b.type + b.findingId ? -1 : 1));
  return { from: input.from, to: input.to, today: input.today, estimatesSuppressed: suppressed ? 'PREGNANCY_ONGOING' : null, days, truncated: input.truncated ?? { observations: false, symptoms: false, checkIns: false }, staleEstimates };
}
