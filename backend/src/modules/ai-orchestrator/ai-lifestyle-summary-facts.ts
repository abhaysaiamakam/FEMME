import type { AiCategory } from '../../generated/prisma/client.js';
import type { SourceRef } from '../cross-condition/dataset.types.js';
import type { AiFact } from './ai-facts.js';

/**
 * Her activity consistency, her recording days and her goal progress as facts for FEMME AI (H5 stage E3). **Pure**: it turns what the lifestyle-summary
 * services already counted into short plain statements. Rules held for every fact here:
 * - **counts and her own durations only**: no target, no streak, no grade, no cause, no advice; a day with nothing recorded is never called missed;
 * - every fact points at the records it counts (so that an answer can cite them), or is not made;
 * - a goal fact is made only when **both** the goal (profile) **and** the kind of record it counts are in use, and carries the category of the records counted;
 * - a goal about visits is not counted here (visits are not offered to FEMME AI), and her own goals and the goal to plan a pregnancy have no count.
 */
type Fact = Omit<AiFact, 'token'>;

export const LIFESTYLE_SUMMARY_DOMAIN = 'journey-lifestyle-summary';
const NOT_ASSESSMENT = 'This counts what she recorded; it is not an assessment, a target or advice, and a day with nothing recorded is not a missed day.';
const provenance = { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } as const;
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`}`;
const have = (count: number) => (count === 1 ? 'has' : 'have');
const words = (code: string) => code.toLowerCase().replace(/_/g, ' ');

export interface CountedRefs { id: string; revision: number | null }
const toRefs = (table: string, refs: readonly CountedRefs[]): SourceRef[] => refs.map((ref) => ({ table, id: ref.id, revision: ref.revision }));

function make(base: { category: AiCategory; kind: string; text: string; when: string | null; refs: SourceRef[]; rank?: 0 | 1 }): Fact | null {
  if (base.refs.length === 0) return null;
  return {
    category: base.category,
    origin: 'DERIVED',
    rank: base.rank ?? 1,
    domain: LIFESTYLE_SUMMARY_DOMAIN,
    kind: base.kind,
    text: base.text,
    when: base.when,
    ref: base.refs[0]!,
    alsoRefs: base.refs.slice(1),
    provenance: { ...provenance },
    flags: [],
  };
}

export interface ActivityConsistencyInput {
  period: { from: string; to: string; days: number };
  activeDays: number;
  entries: number;
  minutesRecorded: number;
  entriesWithoutMinutes: number;
  weeks: ReadonlyArray<{ activeDays: number }>;
  previous: { from: string; to: string; activeDays: number; entries: number; minutesRecorded: number };
  undatedEntries: number;
  incomplete: boolean;
}

/** How many days she logged activity in the last period, set beside the one before, week by week. Nothing is made when she logged none in either period. */
export function activityConsistencyFact(summary: ActivityConsistencyInput, refs: readonly CountedRefs[]): Fact | null {
  const text =
    `Physical activity she logged, ${summary.period.from} to ${summary.period.to} (${summary.period.days} days): on ${plural(summary.activeDays, 'day')}, ${plural(summary.entries, 'entry')}` +
    `${summary.minutesRecorded > 0 ? `, ${summary.minutesRecorded} minutes in the entries that gave a length` : ''}` +
    `${summary.entriesWithoutMinutes > 0 ? ` (${plural(summary.entriesWithoutMinutes, 'entry')} gave no length)` : ''}. ` +
    `The ${summary.period.days} days before (${summary.previous.from} to ${summary.previous.to}): on ${plural(summary.previous.activeDays, 'day')}, ${plural(summary.previous.entries, 'entry')}. ` +
    `Days with activity logged, week by week: ${summary.weeks.map((week) => week.activeDays).join(', ')}.` +
    `${summary.undatedEntries > 0 ? ` ${plural(summary.undatedEntries, 'entry')} ${have(summary.undatedEntries)} no known date and are not counted in any week.` : ''}` +
    `${summary.incomplete ? ' Only her most recent entries could be read, so older ones may be missing.' : ''} ${NOT_ASSESSMENT}`;
  return make({ category: 'LIFESTYLE', kind: 'ACTIVITY_CONSISTENCY', text, when: summary.period.to, refs: toRefs('ActivityEntry', refs) });
}

const LOGS: Readonly<Record<string, { table: string; label: string; kind: string }>> = {
  sleep: { table: 'SleepEntry', label: 'sleep', kind: 'RECORDING_DAYS_SLEEP' },
  activity: { table: 'ActivityEntry', label: 'activity', kind: 'RECORDING_DAYS_ACTIVITY' },
  drinks: { table: 'HydrationEntry', label: 'drinks', kind: 'RECORDING_DAYS_DRINKS' },
  food: { table: 'FoodEntry', label: 'meals', kind: 'RECORDING_DAYS_FOOD' },
  checkIns: { table: 'WellbeingCheckIn', label: 'mood, energy and stress check-ins', kind: 'RECORDING_DAYS_CHECK_INS' },
};

export interface ObservationsInput {
  period: { from: string; to: string; days: number };
  previousPeriod: { from: string; to: string };
  logs: Record<string, { recordedDays: number; entries: number; previousRecordedDays: number; undatedEntries: number; incomplete: boolean; averageMinutes?: number | null }>;
}

/** One statement per log she kept: on how many days she recorded it, and in the period before. A log she kept in neither period has no statement. */
export function recordingDaysFacts(summary: ObservationsInput, refs: Readonly<Record<string, readonly CountedRefs[]>>): Fact[] {
  const out: Fact[] = [];
  for (const [name, log] of Object.entries(summary.logs)) {
    const spec = LOGS[name];
    if (!spec) continue;
    const average = name === 'sleep' && typeof log.averageMinutes === 'number' ? ` The entries that gave a length averaged ${Math.round((log.averageMinutes / 60) * 10) / 10} hours, as she wrote them.` : '';
    const text =
      `Days she recorded ${spec.label}, ${summary.period.from} to ${summary.period.to} (${summary.period.days} days): ${plural(log.recordedDays, 'day')}, ${plural(log.entries, 'entry')}. ` +
      `The ${summary.period.days} days before (${summary.previousPeriod.from} to ${summary.previousPeriod.to}): ${plural(log.previousRecordedDays, 'day')}.${average}` +
      `${log.undatedEntries > 0 ? ` ${plural(log.undatedEntries, 'entry')} ${have(log.undatedEntries)} no known date and are not counted.` : ''}${log.incomplete ? ' Only her most recent entries could be read.' : ''} ${NOT_ASSESSMENT}`;
    const fact = make({ category: 'LIFESTYLE', kind: spec.kind, text, when: summary.period.to, refs: toRefs(spec.table, refs[name] ?? []) });
    if (fact) out.push(fact);
  }
  return out;
}

/** The category of the records each goal counts, or null when FEMME AI does not read that kind (a goal about visits). */
export const GOAL_COUNT_CATEGORY: Readonly<Record<string, AiCategory | null>> = {
  cycles: 'REPRODUCTIVE',
  symptoms: 'CONDITIONS',
  documents: 'LABS_AND_DOCUMENTS',
  medicineDoses: 'MEDICATIONS',
  sleep: 'LIFESTYLE',
  activity: 'LIFESTYLE',
  appointments: null,
};
const COUNTED_WORDS: Readonly<Record<string, readonly [string, string]>> = {
  cycles: ['cycle record', 'cycle records'], symptoms: ['symptom entry', 'symptom entries'], documents: ['document', 'documents'], medicineDoses: ['medicine dose', 'medicine doses'],
  sleep: ['sleep entry', 'sleep entries'], activity: ['activity entry', 'activity entries'],
};

export interface GoalProgressInput {
  period: { days: number };
  goals: ReadonlyArray<{ goalId: string; goalKey: string; setOn: string; revision: number; records: { about: string; recordedInPeriod: number } | null }>;
}

/**
 * One statement per goal she set that counts a kind of record FEMME AI may read: how many such records she added in the last 30 days.
 * Ranked with what describes her (her goals are few and short), so a long list of findings never crowds them out of the facts.
 */
export function goalProgressFacts(summary: GoalProgressInput, used: readonly AiCategory[]): Fact[] {
  if (!used.includes('PROFILE')) return [];
  const out: Fact[] = [];
  for (const goal of summary.goals) {
    if (goal.records === null) continue;
    const category = GOAL_COUNT_CATEGORY[goal.records.about];
    if (!category || !used.includes(category)) continue;
    const text =
      `A goal she set on ${goal.setOn}: ${words(goal.goalKey)}. In the last ${summary.period.days} days she added ${goal.records.recordedInPeriod} ${(COUNTED_WORDS[goal.records.about] ?? ['record', 'records'])[goal.records.recordedInPeriod === 1 ? 0 : 1]} that ${goal.records.recordedInPeriod === 1 ? 'relates' : 'relate'} to it. ` +
      `This counts records only; it does not say how she is doing, and a quiet month is not a failure.`;
    const fact = make({ category, kind: 'GOAL_PROGRESS', text, when: null, rank: 0, refs: [{ table: 'HealthGoal', id: goal.goalId, revision: goal.revision }] });
    if (fact) out.push(fact);
  }
  return out;
}
