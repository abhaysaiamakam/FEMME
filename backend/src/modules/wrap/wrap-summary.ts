/**
 * "Your Year with FEMME" (owner decision, 2026-12-23): her year from her own records, as cards and a garden. Counts only, no model.
 * The garden grows from what she did, never from how well she was, and nothing in it wilts. Wording and thresholds are drafts.
 */

/** Below this many logged days the year is too thin for comparisons: she gets the short version. */
export const SHORT_BELOW_DAYS = 30;
/** A month counts for a comparison when she logged on at least this many days of it, and each half of the year needs this many. */
export const ACTIVE_MONTH_DAYS = 5;
export const ACTIVE_MONTHS_PER_HALF = 4;
/** "Eased": at least this many days in the first half, and at most this share of that rate per logged day in the second. */
export const EASED_MIN_DAYS = 4;
export const EASED_RATE = 0.6;

export const PLANTS = [
  { key: 'NIGHT_FLOWERS', title: 'Night flowers', for: 'sleep' },
  { key: 'POND', title: 'Pond', for: 'water' },
  { key: 'VINE', title: 'Climbing vine', for: 'activity' },
  { key: 'BUTTERFLIES', title: 'Butterflies', for: 'mood check-ins' },
  { key: 'HERBS', title: 'Herbs', for: 'periods and symptoms' },
  { key: 'TREE', title: 'Tree', for: 'visits and reports' },
] as const;
export type PlantKey = (typeof PLANTS)[number]['key'];
export type Stage = 'SEED' | 'SPROUT' | 'BLOOM';

/** Stages come from how many months she did it, so one busy week grows no more than one entry. */
export const stageFor = (months: number): Stage | null => (months >= 9 ? 'BLOOM' : months >= 4 ? 'SPROUT' : months >= 1 ? 'SEED' : null);

/** Never shown, even in her own view, unless she brings it up herself. */
const SENSITIVE = /miscarr|pregnancy loss|still ?birth|abortion|termination|ectopic|molar|bereave/i;

export interface WrapInput {
  year: number;
  /** Days (YYYY-MM-DD) of this year on which she logged each kind. */
  days: Readonly<Record<PlantKey, readonly string[]>>;
  /** What she used before this year, for "new this year". */
  usedBefore: readonly PlantKey[];
  symptoms: ReadonlyArray<{ name: string; day: string }>;
  conditions: ReadonlyArray<{ name: string; addedThisYear: boolean; resolvedThisYear: boolean }>;
  labTests: ReadonlyArray<{ name: string; newThisYear: boolean }>;
  periodStarts: readonly string[];
  /** Recurrences before a period that her current findings state. No count: a finding looks further back than this year. */
  patterns: ReadonlyArray<{ of: string }>;
}

export interface WrapCard {
  key: 'SHOWING_UP' | 'WHAT_EASED' | 'WHATS_NEW' | 'RHYTHM' | 'FOUND_OUT' | 'NEXT_YEAR';
  title: string;
  lines: string[];
}

export interface Wrap {
  year: number;
  short: boolean;
  cards: WrapCard[];
  garden: Array<{ plant: PlantKey; title: string; grownBy: string; months: number; stage: Stage }>;
  /** The only part meant for showing others: no condition, symptom, date or finding. */
  share: { year: number; daysShownUp: number; monthsShownUp: number; garden: Array<{ plant: PlantKey; stage: Stage }> };
  notice: string;
}

const month = (day: string) => Number(day.slice(5, 7));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Symptoms recorded clearly less often in the second half, per logged day, in a year she kept logging. */
export function eased(symptoms: WrapInput['symptoms'], logged: ReadonlySet<string>): Array<{ name: string; first: number; second: number }> {
  const half = (day: string) => (month(day) <= 6 ? 0 : 1);
  const perMonth = new Map<number, number>();
  for (const day of logged) perMonth.set(month(day), (perMonth.get(month(day)) ?? 0) + 1);
  const active = [0, 1].map((h) => [...perMonth].filter(([m, n]) => (m <= 6 ? 0 : 1) === h && n >= ACTIVE_MONTH_DAYS).length);
  if (active.some((months) => months < ACTIVE_MONTHS_PER_HALF)) return [];
  const loggedIn = [0, 1].map((h) => [...logged].filter((day) => half(day) === h).length);
  const byName = new Map<string, { name: string; days: [Set<string>, Set<string>] }>();
  for (const { name, day } of symptoms) {
    const key = name.trim().toLowerCase();
    const entry = byName.get(key) ?? { name: name.trim(), days: [new Set<string>(), new Set<string>()] };
    entry.days[half(day)]!.add(day);
    byName.set(key, entry);
  }
  return [...byName.values()]
    .map((entry) => ({ name: entry.name, first: entry.days[0].size, second: entry.days[1].size }))
    .filter((item) => !SENSITIVE.test(item.name) && item.first >= EASED_MIN_DAYS && item.second / loggedIn[1]! <= (item.first / loggedIn[0]!) * EASED_RATE)
    .sort((a, b) => b.first - b.second - (a.first - a.second) || a.name.localeCompare(b.name))
    .slice(0, 3);
}

export function buildWrap(input: WrapInput): Wrap {
  const logged = new Set(PLANTS.flatMap((plant) => input.days[plant.key]));
  const months = new Set([...logged].map(month)).size;
  const short = logged.size < SHORT_BELOW_DAYS;
  const garden = PLANTS.flatMap((plant) => {
    const count = new Set(input.days[plant.key].map(month)).size;
    const stage = stageFor(count);
    return stage ? [{ plant: plant.key, title: plant.title, grownBy: plant.for, months: count, stage }] : [];
  });

  const cards: WrapCard[] = [];
  const add = (key: WrapCard['key'], title: string, lines: string[]) => { if (lines.length) cards.push({ key, title, lines }); };
  if (logged.size) add('SHOWING_UP', 'You showed up for yourself', [`You logged something on ${plural(logged.size, 'day')} across ${plural(months, 'month')}.`]);

  if (!short) {
    add('WHAT_EASED', 'What eased', [
      ...eased(input.symptoms, logged).map((item) => `${item.name}: recorded on ${plural(item.first, 'day')} from January to June and ${plural(item.second, 'day')} since July.`),
      ...input.conditions.filter((c) => c.resolvedThisYear && !SENSITIVE.test(c.name)).map((c) => `You marked ${c.name} as resolved.`),
    ]);
    const started = PLANTS.filter((plant) => input.days[plant.key].length > 0 && !input.usedBefore.includes(plant.key) && input.usedBefore.length > 0);
    const added = input.conditions.filter((c) => c.addedThisYear && !c.resolvedThisYear && !SENSITIVE.test(c.name)).map((c) => c.name);
    const tests = [...new Set(input.labTests.filter((t) => t.newThisYear && !SENSITIVE.test(t.name)).map((t) => t.name))];
    add('WHATS_NEW', 'What’s new', [
      ...(started.length ? [`You began tracking ${started.map((plant) => plant.for).join(', ')}.`] : []),
      ...(added.length ? [`Added to your record: ${added.join(', ')}.`] : []),
      ...(tests.length ? [`First results recorded for: ${tests.slice(0, 5).join(', ')}.`] : []),
    ]);
    const starts = [...new Set(input.periodStarts)].sort();
    // a gap longer than 90 days is usually a pause or a missed entry, not one cycle
    const gaps = starts.slice(1).map((day, i) => (Date.parse(day) - Date.parse(starts[i]!)) / 86_400_000).filter((gap) => gap >= 15 && gap <= 90);
    if (gaps.length >= 2) {
      const [low, high] = [Math.min(...gaps), Math.max(...gaps)];
      add('RHYTHM', 'Your body’s rhythm', [`You recorded ${plural(starts.length, 'period')}, ${low === high ? `${low}` : `${low} to ${high}`} days apart.`]);
    }
    add('FOUND_OUT', 'What you found out', input.patterns
      .filter((pattern) => !SENSITIVE.test(pattern.of))
      // headaches and migraines say the same thing to her: tell it once
      .filter((pattern, i, all) => all.findIndex((other) => other.of === pattern.of) === i && (!/migraine/i.test(pattern.of) || !all.some((other) => /headache/i.test(other.of))))
      .slice(0, 2)
      .map((pattern) => `In your records, ${pattern.of.toLowerCase()} often came in the days before a period. This is a pattern, not a cause.`));
  }

  const growable = ['NIGHT_FLOWERS', 'POND', 'VINE', 'BUTTERFLIES'] as const;
  const next = growable.map((key) => ({ plant: PLANTS.find((p) => p.key === key)!, months: new Set(input.days[key].map(month)).size })).filter((item) => item.months < 9).sort((a, b) => a.months - b.months)[0];
  add('NEXT_YEAR', 'For next year', [
    ...(next ? [`If you would like, grow your ${next.plant.title.toLowerCase()} by logging ${next.plant.for}.`] : []),
    ...(cards.some((card) => card.key === 'FOUND_OUT') ? ['Consider showing your doctor what you found.'] : []),
  ]);

  return {
    year: input.year,
    short,
    cards,
    garden,
    share: { year: input.year, daysShownUp: logged.size, monthsShownUp: months, garden: garden.map(({ plant, stage }) => ({ plant, stage })) },
    notice: 'Made from what you recorded. Fewer entries can mean you logged less, not that something changed. This is not a health assessment.',
  };
}
