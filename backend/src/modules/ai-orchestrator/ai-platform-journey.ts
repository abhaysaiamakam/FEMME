import type { AiCategory } from '../../generated/prisma/client.js';
import type { SourceRef } from '../cross-condition/dataset.types.js';
import type { AiFact } from './ai-facts.js';

/**
 * What FEMME AI is told about the parts of her platform that are not one record (M14.5 D3 to D6): her wellness entries, the condition
 * modules she switched on, her fertility and pregnancy tools, and her timeline. Everything here is **pure**: it turns what her own
 * services already returned into short plain statements, so it needs no model and no database to test.
 *
 * Rules held for every fact in this file (the same as the earlier journey facts):
 * - **structured values only**: counts, levels she chose, dates, codes. Her free text (a note, a food description, a milestone title,
 *   what she drank) is never put into a fact, so nothing she typed can look like an instruction;
 * - what she recorded is **described as what she recorded**, never as a diagnosis, a severity of a condition or a cause;
 * - a kind appears only when its category is in use, which the contributor decides before calling these.
 */
type Fact = Omit<AiFact, 'token'>;

export const PLATFORM_DOMAINS = ['journey-wellness', 'journey-modules', 'journey-module-pages', 'journey-fertility', 'journey-pregnancy-tools', 'journey-pregnancy-tracking', 'journey-behaviour', 'journey-timeline', 'journey-condition-details', 'journey-lifestyle-summary'] as const;

interface Stamped {
  id: string;
  source?: string;
  verification?: string;
  inputChannel?: string;
  revision?: number;
}

const provenanceOf = (row: Partial<Stamped> | undefined) => ({ source: row?.source ?? 'USER_ENTERED', verification: row?.verification ?? 'UNVERIFIED', inputChannel: row?.inputChannel ?? 'FORM' });
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`}`;
const round1 = (value: number) => Math.round(value * 10) / 10;
const words = (code: string) => code.toLowerCase().replace(/_/g, ' ');
const countBy = <T>(rows: readonly T[], key: (row: T) => string | null | undefined): Array<[string, number]> => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = key(row);
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
const listed = (pairs: ReadonlyArray<[string, number]>) => pairs.map(([name, count]) => `${words(name)} ${count}`).join(', ');

/** A partial date as her record serves it: `{ value, precision, timeZone? }`. A calendar day, or null when it is not a day. */
export function dayOf(view: unknown, fallbackZone = 'UTC'): string | null {
  if (!view || typeof view !== 'object') return null;
  const { value, precision, timeZone } = view as { value?: unknown; precision?: unknown; timeZone?: unknown };
  if (typeof value !== 'string') return null;
  if (precision === 'DAY') return value;
  if (precision !== 'DATETIME') return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: typeof timeZone === 'string' && timeZone ? timeZone : fallbackZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

export interface Window {
  from: string;
  to: string;
}
const within = (day: string | null, window: Window) => day !== null && day >= window.from && day <= window.to;

type Dated<R> = { row: R; day: string };
/** The rows whose day is inside the window, newest first; rows with no day are counted separately. */
function placed<R extends Stamped>(rows: readonly R[], dayFor: (row: R) => string | null, window: Window): { inside: Array<Dated<R>>; undated: number } {
  const inside: Array<Dated<R>> = [];
  let undated = 0;
  for (const row of rows) {
    const day = dayFor(row);
    if (day === null) undated += 1;
    else if (within(day, window)) inside.push({ row, day });
  }
  inside.sort((a, b) => (a.day === b.day ? b.row.id.localeCompare(a.row.id) : b.day.localeCompare(a.day)));
  return { inside, undated };
}

function summaryFact<R extends Stamped>(base: { category: AiCategory; domain: string; kind: string; table: string; text: string; inside: Array<Dated<R>>; origin: Fact['origin']; rank?: 0 | 1 | 2 }): Fact {
  const newest = base.inside[0];
  const refs: SourceRef[] = base.inside.slice(0, 60).map(({ row }) => ({ table: base.table, id: row.id, revision: row.revision ?? null }));
  return {
    category: base.category,
    origin: base.origin,
    rank: base.rank ?? 1,
    domain: base.domain,
    kind: base.kind,
    text: base.text,
    when: newest?.day ?? null,
    ref: refs[0],
    alsoRefs: refs.slice(1),
    provenance: provenanceOf(newest?.row),
    flags: [],
  };
}

const span = (window: Window) => `${window.from} to ${window.to}`;
const NOT_ASSESSMENT = 'This describes what she recorded; it is not an assessment of her health.';

// ------------------------------------------------------------------ wellness

export interface SleepRow extends Stamped { startedOn?: unknown; endedOn?: unknown; durationMinutes?: number | null; quality?: string | null }
export interface ActivityRow extends Stamped { startedOn?: unknown; durationMinutes?: number | null; steps?: number | null; effort?: string | null }
export interface FoodRow extends Stamped { occurredOn?: unknown; mealType?: string | null }
export interface HydrationRow extends Stamped { occurredOn?: unknown; amount?: unknown; unitCode?: string | null }
export interface CheckInRow extends Stamped { occurredOn?: unknown; kind?: string | null; rating?: number | null; stressLevel?: string | null }
export interface LifestyleProfileRow extends Stamped {
  activityLevel?: string | null;
  dietPattern?: string | null;
  typicalSleepHours?: unknown;
  sleepQuality?: string | null;
  smokingStatus?: string | null;
  alcoholUse?: string | null;
  occupationStress?: string | null;
}

/** Sleep, activity, food, hydration and check-ins she logged in the window, as one statement each (never the notes or descriptions). */
export function wellnessFacts(input: { sleep: readonly SleepRow[]; activity: readonly ActivityRow[]; food: readonly FoodRow[]; hydration: readonly HydrationRow[]; checkIns: readonly CheckInRow[]; profile: LifestyleProfileRow | null; window: Window; zone: string }): Fact[] {
  const out: Fact[] = [];
  const { window } = input;
  const base = { category: 'LIFESTYLE' as const, domain: 'journey-wellness', origin: 'SERIES' as const };

  const sleep = placed(input.sleep, (row) => dayOf(row.endedOn, input.zone) ?? dayOf(row.startedOn, input.zone), window);
  if (sleep.inside.length > 0) {
    const durations = sleep.inside.map(({ row }) => row.durationMinutes).filter((value): value is number => typeof value === 'number' && value > 0);
    const hours = durations.length > 0 ? ` ${plural(durations.length, 'entry')} had a length, averaging ${round1(durations.reduce((a, b) => a + b, 0) / durations.length / 60)} hours (shortest ${round1(Math.min(...durations) / 60)}, longest ${round1(Math.max(...durations) / 60)}).` : '';
    const quality = countBy(sleep.inside, ({ row }) => row.quality);
    out.push(summaryFact({ ...base, kind: 'SLEEP_SUMMARY', table: 'SleepEntry', inside: sleep.inside, text: `Sleep she logged (${span(window)}): ${plural(sleep.inside.length, 'entry')}.${hours}${quality.length > 0 ? ` How she rated her sleep: ${listed(quality)}.` : ''} ${NOT_ASSESSMENT}` }));
  }
  const activity = placed(input.activity, (row) => dayOf(row.startedOn, input.zone), window);
  if (activity.inside.length > 0) {
    const minutes = activity.inside.map(({ row }) => row.durationMinutes).filter((value): value is number => typeof value === 'number' && value > 0);
    const effort = countBy(activity.inside, ({ row }) => row.effort);
    const steps = activity.inside.map(({ row }) => row.steps).filter((value): value is number => typeof value === 'number' && value > 0);
    out.push(summaryFact({ ...base, kind: 'ACTIVITY_SUMMARY', table: 'ActivityEntry', inside: activity.inside, text: `Physical activity she logged (${span(window)}): ${plural(activity.inside.length, 'entry')} on ${plural(new Set(activity.inside.map((item) => item.day)).size, 'day')}${minutes.length > 0 ? `, ${minutes.reduce((a, b) => a + b, 0)} minutes in all` : ''}${steps.length > 0 ? `, ${steps.reduce((x, y) => x + y, 0)} steps on the entries that have a count` : ''}${effort.length > 0 ? `; effort she gave: ${listed(effort)}` : ''}. ${NOT_ASSESSMENT}` }));
  }
  const food = placed(input.food, (row) => dayOf(row.occurredOn, input.zone), window);
  if (food.inside.length > 0) {
    const meals = countBy(food.inside, ({ row }) => row.mealType);
    out.push(summaryFact({ ...base, kind: 'FOOD_SUMMARY', table: 'FoodEntry', inside: food.inside, text: `Meals she logged (${span(window)}): ${plural(food.inside.length, 'entry')} on ${plural(new Set(food.inside.map((item) => item.day)).size, 'day')}; by meal: ${listed(meals)}. Only the kind of meal is counted here, not what she wrote. ${NOT_ASSESSMENT}` }));
  }
  const water = placed(input.hydration, (row) => dayOf(row.occurredOn, input.zone), window);
  if (water.inside.length > 0) {
    const units = countBy(water.inside, ({ row }) => row.unitCode);
    const main = units[0]?.[0];
    const total = water.inside.filter(({ row }) => row.unitCode === main).reduce((sum, { row }) => sum + Number(row.amount ?? 0), 0);
    out.push(summaryFact({ ...base, kind: 'HYDRATION_SUMMARY', table: 'HydrationEntry', inside: water.inside, text: `Drinks she logged (${span(window)}): ${plural(water.inside.length, 'entry')} on ${plural(new Set(water.inside.map((item) => item.day)).size, 'day')}${main && Number.isFinite(total) && total > 0 ? `; ${round1(total)} ${main} in the most-used unit` : ''}. ${NOT_ASSESSMENT}` }));
  }
  const checkIns = placed(input.checkIns, (row) => dayOf(row.occurredOn, input.zone), window);
  for (const kind of ['MOOD', 'ENERGY', 'FATIGUE', 'STRESS']) {
    const mine = checkIns.inside.filter(({ row }) => row.kind === kind);
    if (mine.length === 0) continue;
    const ratings = mine.map(({ row }) => row.rating).filter((value): value is number => typeof value === 'number');
    const levels = countBy(mine, ({ row }) => row.stressLevel);
    const detail = kind === 'STRESS' && levels.length > 0 ? `levels she chose: ${listed(levels)}` : ratings.length > 0 ? `her ratings (1 to 5) averaged ${round1(ratings.reduce((a, b) => a + b, 0) / ratings.length)}, from ${Math.min(...ratings)} to ${Math.max(...ratings)}` : 'no rating given';
    out.push(summaryFact({ ...base, kind: `CHECK_IN_${kind}`, table: 'WellbeingCheckIn', inside: mine, text: `${words(kind)} check-ins she made (${span(window)}): ${plural(mine.length, 'check-in')}; ${detail}. Her own ratings, never scored or interpreted. ${NOT_ASSESSMENT}` }));
  }
  const profile = input.profile;
  if (profile) {
    const parts = [
      profile.activityLevel && `usual activity ${words(profile.activityLevel)}`,
      profile.dietPattern && `eating pattern ${words(profile.dietPattern)}`,
      profile.typicalSleepHours !== null && profile.typicalSleepHours !== undefined && `typical sleep ${Number(profile.typicalSleepHours)} hours`,
      profile.sleepQuality && `sleep quality ${words(profile.sleepQuality)}`,
      profile.smokingStatus && `smoking: ${words(profile.smokingStatus)}`,
      profile.alcoholUse && `alcohol: ${words(profile.alcoholUse)}`,
      profile.occupationStress && `stress at work ${words(profile.occupationStress)}`,
    ].filter(Boolean);
    if (parts.length > 0) out.push({ ...base, rank: 0, kind: 'LIFESTYLE_PROFILE', text: `Her usual lifestyle, as she described it: ${parts.join('; ')}. ${NOT_ASSESSMENT}`, when: null, ref: { table: 'LifestyleProfile', id: profile.id, revision: profile.revision ?? null }, provenance: provenanceOf(profile), flags: [], origin: 'SERIES' });
  }
  return out;
}

// ------------------------------------------------------------------ modules

export interface ModuleSectionRow {
  section: string;
  total: number;
  undated: number;
  latest: unknown;
}

const MODULE_WORDS: Record<string, string> = {
  pcos: 'PCOS',
  migraine: 'migraine',
  thyroid: 'thyroid health',
  endometriosis: 'endometriosis',
  adenomyosis: 'adenomyosis',
  pmdd: 'PMDD',
  menopause: 'perimenopause and menopause',
  'cycle-tracking': 'cycle tracking',
  fertility: 'fertility',
  'pregnancy-journey': 'the pregnancy journey',
  documents: 'documents and reports',
  'health-records': 'health records',
};
export const moduleWords = (key: string) => MODULE_WORDS[key] ?? key;

/** Which modules she switched on, said once. It is her choice, not a finding: a module being on says nothing about a diagnosis. */
export function enabledModulesFact(input: { anchor: { table: string; id: string } | null; modules: readonly string[]; journeys: readonly string[] }): Fact | null {
  if (!input.anchor || (input.modules.length === 0 && input.journeys.length === 0)) return null;
  return {
    category: 'PROFILE',
    origin: 'RECORD',
    rank: 0,
    domain: 'journey-modules',
    kind: 'ENABLED_MODULES',
    text: `Parts of FEMME she switched on herself: ${input.modules.length > 0 ? input.modules.map(moduleWords).join(', ') : 'none'}${input.journeys.length > 0 ? `; journeys she chose: ${input.journeys.map(words).join(', ')}` : ''}. This is her own choice of what to track, not a diagnosis.`,
    when: null,
    ref: { table: input.anchor.table, id: input.anchor.id, revision: null },
    provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
    flags: [],
  };
}

/** One condition module's own summary: how many records sit under each of its sections, and the newest date. Counts, never a record. */
export function moduleSummaryFact(input: { key: string; sections: readonly ModuleSectionRow[]; conditionId: string | null; anchor: { table: string; id: string } | null; window: Window; zone: string }): Fact | null {
  const lines = input.sections
    .filter((section) => section.total > 0 || section.undated > 0)
    .map((section) => {
      const latest = typeof section.latest === 'string' ? section.latest.slice(0, 10) : dayOf(section.latest, input.zone);
      return `${words(section.section)}: ${section.total}${latest ? ` (latest ${latest})` : ''}${section.undated > 0 ? `, ${section.undated} without a date` : ''}`;
    });
  // a page with nothing under it says nothing: it must not make an empty record look like something was recorded
  if (lines.length === 0) return null;
  const ref = input.conditionId ? { table: 'MedicalCondition', id: input.conditionId, revision: null } : input.anchor ? { table: input.anchor.table, id: input.anchor.id, revision: null } : null;
  if (!ref) return null;
  return {
    category: 'CONDITIONS',
    origin: 'DERIVED',
    rank: 0,
    domain: 'journey-module-pages',
    kind: 'MODULE_SUMMARY',
    text: `Her ${moduleWords(input.key)} page (switched on by her), ${span(input.window)}: ${lines.join('; ')}. These are counts of records she placed there, not a diagnosis or a severity.`,
    when: null,
    ref,
    provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
    flags: [],
  };
}

// ------------------------------------------------------------------ fertility and pregnancy tools

export interface TryingRow extends Stamped { startedOn?: unknown; endedOn?: unknown; ending?: string | null }
export interface TestRow extends Stamped { day?: unknown; result?: string | null }

const plainDay = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 10) : null);

export function fertilityFacts(input: { trying: readonly TryingRow[]; tests: readonly TestRow[] }): Fact[] {
  const out: Fact[] = [];
  const base = { category: 'REPRODUCTIVE' as const, domain: 'journey-fertility', origin: 'DERIVED' as const, rank: 1 as const };
  const periods = input.trying.map((row) => ({ row, start: plainDay(row.startedOn), end: plainDay(row.endedOn) })).filter((item) => item.start !== null).sort((a, b) => b.start!.localeCompare(a.start!));
  if (periods.length > 0) {
    const open = periods.find((item) => item.end === null);
    const endings = countBy(periods.filter((item) => item.end !== null), (item) => item.row.ending ?? 'NOT_SAID');
    out.push({ ...base, kind: 'TRYING_TO_CONCEIVE', text: `Her record of trying to conceive: ${open ? `she is currently trying (since ${open.start})` : 'she is not currently trying'}; ${plural(periods.length, 'period')} recorded${endings.length > 0 ? `; how earlier periods ended: ${listed(endings)}` : ''}. This is what she recorded, not an assessment of fertility.`, when: periods[0].start, ref: { table: 'TryingPeriod', id: periods[0].row.id, revision: periods[0].row.revision ?? null }, alsoRefs: periods.slice(1, 30).map((item) => ({ table: 'TryingPeriod', id: item.row.id, revision: item.row.revision ?? null })), provenance: provenanceOf(periods[0].row), flags: open ? ['OPEN_ENDED'] : [] });
  }
  const tests = input.tests.map((row) => ({ row, day: plainDay(row.day) })).filter((item) => item.day !== null).sort((a, b) => b.day!.localeCompare(a.day!));
  if (tests.length > 0) {
    const results = countBy(tests, (item) => item.row.result);
    out.push({ ...base, kind: 'PREGNANCY_TESTS', text: `Home pregnancy tests she recorded: ${plural(tests.length, 'test')}; results: ${listed(results)}; the latest was on ${tests[0].day} (${words(tests[0].row.result ?? 'not said')}). A home test she recorded is not a confirmed pregnancy.`, when: tests[0].day, ref: { table: 'PregnancyTest', id: tests[0].row.id, revision: tests[0].row.revision ?? null }, alsoRefs: tests.slice(1, 30).map((item) => ({ table: 'PregnancyTest', id: item.row.id, revision: item.row.revision ?? null })), provenance: provenanceOf(tests[0].row), flags: [] });
  }
  return out;
}

export interface MilestoneRow extends Stamped { day?: unknown }
export interface BodyChangeRow extends Stamped { day?: unknown; category?: string | null }

/** Milestones and body changes of one ongoing pregnancy: counts and dates; her titles and notes are private text and are not used. */
export function pregnancyToolsFacts(input: { pregnancyId: string; milestones: readonly MilestoneRow[]; bodyChanges: readonly BodyChangeRow[] }): Fact[] {
  const out: Fact[] = [];
  const base = { category: 'PREGNANCY' as const, domain: 'journey-pregnancy-tools', origin: 'DERIVED' as const, rank: 1 as const };
  const milestones = input.milestones.map((row) => ({ row, day: plainDay(row.day) })).sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
  if (milestones.length > 0) out.push({ ...base, kind: 'PREGNANCY_MILESTONES', text: `Milestones she recorded in this pregnancy: ${plural(milestones.length, 'milestone')}${milestones[0].day ? `, the latest on ${milestones[0].day}` : ''}. The titles she wrote are private and are not used here.`, when: milestones[0].day, ref: { table: 'PregnancyMilestone', id: milestones[0].row.id, revision: milestones[0].row.revision ?? null }, alsoRefs: milestones.slice(1, 30).map((item) => ({ table: 'PregnancyMilestone', id: item.row.id, revision: item.row.revision ?? null })), provenance: provenanceOf(milestones[0].row), flags: [] });
  const changes = input.bodyChanges.map((row) => ({ row, day: plainDay(row.day) })).sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
  if (changes.length > 0) out.push({ ...base, kind: 'PREGNANCY_BODY_CHANGES', text: `Changes in her body she recorded in this pregnancy: ${plural(changes.length, 'note')}; by area: ${listed(countBy(changes, (item) => item.row.category))}${changes[0].day ? `; the latest on ${changes[0].day}` : ''}. Her own notes are private and are not used here.`, when: changes[0].day, ref: { table: 'PregnancyBodyChange', id: changes[0].row.id, revision: changes[0].row.revision ?? null }, alsoRefs: changes.slice(1, 30).map((item) => ({ table: 'PregnancyBodyChange', id: item.row.id, revision: item.row.revision ?? null })), provenance: provenanceOf(changes[0].row), flags: [] });
  return out;
}

// ------------------------------------------------------------------ her counting tools, lists and feeding log

interface Counted { id: string; revision?: number; source?: string; verification?: string; inputChannel?: string }
export interface MovementRow extends Counted { startedAt: Date; movements: number; worried: boolean }
export interface ContractionView {
  data: ReadonlyArray<{ id: string; startedAt: Date }>;
  summary: { count: number; averageIntervalSeconds: number | null; averageDurationSeconds: number | null; windowHours: number };
  patternReachesLimit: boolean;
}
export interface PlanRow extends Counted { kind: string; text: string; done: boolean }
export interface FeedRow extends Counted { kind: string; day: string; startTime: string | null; durationMinutes: number | null; amount: number | null; amountUnit: string | null; concern: boolean }

const minutes = (seconds: number) => `${round1(seconds / 60)} minutes`;
const refsOf = (table: string, rows: ReadonlyArray<{ id: string; revision?: number }>) => rows.slice(0, 60).map((row) => ({ table, id: row.id, revision: row.revision ?? null }));

/**
 * Counts, times and ticks only. Her notes and her own list lines are free text and are never given to a model; only the standard list's
 * lines are named. Nothing here calls a count or a pattern normal, low, enough or too little.
 */
export function pregnancyTrackingFacts(input: {
  movements: readonly MovementRow[];
  contractions: ContractionView | null;
  plan: readonly PlanRow[];
  standardLines: ReadonlySet<string>;
  feeds: readonly FeedRow[];
  today: string;
}): Fact[] {
  const out: Fact[] = [];
  const base = { category: 'PREGNANCY_TRACKING' as const, domain: 'journey-pregnancy-tracking', origin: 'DERIVED' as const, rank: 1 as const };
  const add = (table: string, kind: string, text: string, when: string | null, rows: ReadonlyArray<Counted | { id: string }>) => {
    const [first, ...rest] = refsOf(table, rows);
    out.push({ ...base, kind, text, when, ref: first, alsoRefs: rest, provenance: provenanceOf(rows[0] as Counted), flags: [] });
  };

  if (input.movements.length > 0) {
    const [latest] = input.movements;
    const day = dayOf(latest.startedAt, 'UTC');
    const worried = input.movements.filter((row) => row.worried).length;
    add('MovementSession', 'MOVEMENT_COUNTS', `Baby movement counting she recorded: ${plural(input.movements.length, 'session')}; the latest on ${day} counted ${plural(latest.movements, 'movement')}${worried > 0 ? `; she marked herself worried in ${plural(worried, 'session')}` : ''}. A count does not show how the baby is.`, day, input.movements);
  }

  const timed = input.contractions;
  if (timed && timed.data.length > 0) {
    const day = dayOf(timed.data[timed.data.length - 1].startedAt, 'UTC');
    const { count, averageIntervalSeconds, averageDurationSeconds, windowHours } = timed.summary;
    add('Contraction', 'CONTRACTION_TIMES', `Contractions she timed in the last ${windowHours} hours: ${count}${averageIntervalSeconds === null ? '' : `, on average ${minutes(averageIntervalSeconds)} apart`}${averageDurationSeconds === null ? '' : `, lasting on average ${Math.round(averageDurationSeconds)} seconds`}.${timed.patternReachesLimit ? ' The timed pattern has reached the limit at which the app tells her to contact her maternity unit.' : ''}`, day, [...timed.data].reverse());
  }

  for (const [kind, label] of [['CHECKLIST', 'Hospital bag checklist'], ['BIRTH_PLAN', 'Birth plan']] as const) {
    const rows = input.plan.filter((row) => row.kind === kind);
    if (rows.length === 0) continue;
    const done = rows.filter((row) => row.done).length;
    const open = rows.filter((row) => !row.done);
    const named = kind === 'CHECKLIST' ? open.filter((row) => input.standardLines.has(row.text)).map((row) => row.text) : [];
    const own = kind === 'CHECKLIST' ? open.length - named.length : 0;
    add('PlanItem', kind === 'CHECKLIST' ? 'CHECKLIST_PROGRESS' : 'BIRTH_PLAN_PROGRESS', `${label}: ${done} of ${plural(rows.length, 'line')} ticked.${named.length > 0 ? ` Standard items not yet ticked: ${named.join('; ')}.` : ''}${own > 0 ? ` Also not ticked: ${plural(own, 'line')} she wrote herself, not shown here.` : ''}`, null, rows);
  }

  if (input.feeds.length > 0) {
    const describe = (rows: readonly FeedRow[]) => {
      const breast = rows.filter((row) => row.kind === 'BREAST');
      const totals = new Map<string, number>();
      for (const row of rows) if (row.kind !== 'BREAST' && row.amount !== null && row.amountUnit) totals.set(`${words(row.kind)}|${row.amountUnit}`, round1((totals.get(`${words(row.kind)}|${row.amountUnit}`) ?? 0) + row.amount));
      const parts = [...(breast.length > 0 ? [`${plural(breast.length, 'breastfeed')} (${breast.reduce((sum, row) => sum + (row.durationMinutes ?? 0), 0)} minutes)`] : []), ...[...totals].map(([key, total]) => { const [what, unit] = key.split('|'); return `${total} ${unit === 'ML' ? 'ml' : 'fl oz'} of ${what}`; })];
      return `${plural(rows.length, 'feed')}${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`;
    };
    const today = input.feeds.filter((row) => row.day === input.today);
    const [latest] = input.feeds;
    const worried = input.feeds.filter((row) => row.concern).length;
    add('FeedingEntry', 'FEEDING_LOG', `Feeding log she kept. Today (${input.today}): ${today.length > 0 ? describe(today) : 'no feed recorded'}. Last 7 days including today: ${describe(input.feeds)}. Latest feed: ${latest.day}${latest.startTime ? ` at ${latest.startTime}` : ''}.${worried > 0 ? ` She marked a worry on ${plural(worried, 'feed')}.` : ''} Nothing here says whether this is enough.`, latest.day, input.feeds);
  }
  return out;
}

// ------------------------------------------------------------------ timeline and details

/** Which kind of her records each timeline group is, for the one rule that a count appears only when its kind is in use. */
export const TIMELINE_GROUP_CATEGORY: Readonly<Record<string, AiCategory | null>> = {
  conditions: 'CONDITIONS',
  events: 'CONDITIONS',
  symptoms: 'CONDITIONS',
  reproductive: 'REPRODUCTIVE',
  milestones: 'CONDITIONS',
  allergies: 'PROFILE',
  medications: 'MEDICATIONS',
  measurements: 'MEASUREMENTS',
  laboratory: 'LABS_AND_DOCUMENTS',
  // the original documents are files; only values read from them enter, through their own contributor
  documents: null,
  lifestyle: 'LIFESTYLE',
  // check-ins only: the journal's words never enter (the contributor leaves the journal types out of the count)
  wellbeing: 'LIFESTYLE',
};

export interface TimelineCount {
  group: string;
  category: AiCategory;
  total: number;
  /** The newest entry of the group, a real record of hers: what the statement points at. */
  newest: { table: string; id: string; day: string | null } | null;
}

export function timelineFacts(input: { counts: readonly TimelineCount[]; window: Window }): Fact[] {
  const byCategory = new Map<AiCategory, TimelineCount[]>();
  for (const item of input.counts) if (item.newest) byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), item]);
  return [...byCategory.entries()].map(([category, groups]) => {
    const newest = [...groups].sort((a, b) => (b.newest!.day ?? '').localeCompare(a.newest!.day ?? ''))[0].newest!;
    return {
      category,
      origin: 'DERIVED' as const,
      rank: 0 as const,
      domain: 'journey-timeline',
      kind: 'TIMELINE_COUNTS',
      text: `Her health timeline (${span(input.window)}) holds, for this kind of records: ${groups.map((group) => `${words(group.group)} ${group.total}`).join(', ')}. Counts of dated entries only.`,
      when: null,
      ref: { table: newest.table, id: newest.id, revision: null },
      provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
      flags: [],
    };
  });
}

export interface DetailCounts {
  skinHair: Array<[string, number]>;
  /** The newest of those records, so the statement points at a real one. */
  skinHairNewestId: string | null;
}

/**
 * Where on her body she recorded acne, hair growth or hair loss (the PCOS page). Her answers about whether a medicine helped a migraine
 * or pelvic pain are **not** totalled here: the module that holds them is built so that nothing totals them or calls a medicine
 * effective (M10.3 D7, CND-END-010), and FEMME AI follows that rule. The doses themselves are read as medication records.
 */
export function conditionDetailFacts(input: { details: DetailCounts }): Fact[] {
  if (input.details.skinHair.length === 0 || !input.details.skinHairNewestId) return [];
  return [
    {
      category: 'CONDITIONS',
      origin: 'DERIVED',
      rank: 0,
      domain: 'journey-condition-details',
      kind: 'SKIN_HAIR_AREAS',
      text: `Where on her body she recorded acne, hair growth or hair loss: ${listed(input.details.skinHair)} (number of records per area). Locations she chose from a list.`,
      when: null,
      ref: { table: 'SkinHairDetail', id: input.details.skinHairNewestId, revision: null },
      provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
      flags: [],
    },
  ];
}

/** Changes from her own usual in the phone signals she switched on. Never a charging or battery figure, never a reason, never health. */
export function behaviourFacts(changes: ReadonlyArray<{ signal: string; title: string; asks: boolean; state: string; usual?: number; recent?: number; to?: string; recordId?: string }>): Fact[] {
  return changes.filter((item) => item.asks && (item.state === 'HIGHER' || item.state === 'LOWER')).map((item) => ({
    category: 'BEHAVIOUR' as const, domain: 'journey-behaviour', origin: 'DERIVED' as const, rank: 1 as const, kind: 'ROUTINE_CHANGE',
    text: `${item.title}: the last seven days were ${item.state === 'HIGHER' ? 'higher' : 'lower'} than her own usual (usually ${item.usual}, lately ${item.recent}). This is phone or movement data, not a health measurement, and does not say why.`,
    when: item.to ?? null, ref: { table: 'BehaviourDay', id: item.recordId ?? item.signal, revision: 1 }, alsoRefs: [], provenance: { source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', inputChannel: 'CONNECTED_DATA' }, flags: [],
  }));
}
