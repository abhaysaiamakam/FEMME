import type { SourceRef } from '../cross-condition/dataset.types.js';
import type { AiFact } from './ai-facts.js';

/**
 * Condition-journey facts for FEMME AI (M13.9): her daily PMDD entries, her daily bleeding, her attempts log and the stage of life she
 * confirmed. Everything here is **pure**: it turns rows that were already read, through each record's own owner-only service, into short
 * plain statements (a contributor gives facts of one origin only, so a daily kind's newest days carry the series origin too). Daily kinds enter as a **summary** of the reading window with the records behind it, plus the newest few days;
 * the attempts log enters **only as a count**, never as dates (plan D4, D5). None of these records has free text, so nothing in a fact can
 * carry an instruction. What she recorded is described as what she recorded: never as a diagnosis, a severity of a condition or a cause.
 */
export const NEWEST_DAYS = 7;
/** Most records a summary names as the ones behind it (engineering value). */
export const MAX_REFS = 60;

type Fact = Omit<AiFact, 'token'>;

const LEVEL_WORDS: Record<string, string> = { NONE: 'none', A_LITTLE: 'a little', QUITE_A_LOT: 'quite a lot', SEVERE: 'severe', NOT_SAID: 'not said' };
/** One of her levels as a plain string: anything that is not a string is "not said". */
const levelOf = (value: unknown): string => (typeof value === 'string' ? value : 'NOT_SAID');
const LEVEL_ORDER = ['NONE', 'A_LITTLE', 'QUITE_A_LOT', 'SEVERE', 'NOT_SAID'] as const;
const PMDD_ITEM_WORDS: Record<string, string> = { irritability: 'irritability', anxiety: 'anxiety', lowMood: 'low mood', dayAffected: 'how much the day was affected', lifeAffected: 'how much daily life was affected' };
const INTENSITY_ORDER = ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'] as const;

export interface PmddDayRow {
  id: string;
  day: string;
  revision?: number;
  source?: string;
  verification?: string;
  inputChannel?: string;
  cycle: { cycleDay: number | null };
  [item: string]: unknown;
}

export interface BleedingDayRow {
  id: string;
  day: string;
  intensity: string;
  revision?: number;
  source?: string;
  verification?: string;
  inputChannel?: string;
}

const provenanceOf = (row: { source?: string; verification?: string; inputChannel?: string }) => ({ source: row.source ?? 'USER_ENTERED', verification: row.verification ?? 'UNVERIFIED', inputChannel: row.inputChannel ?? 'FORM' });

/** The records a summary rests on: the newest first, capped, and the first of them is the fact's own reference. */
function refsOf(table: string, rows: ReadonlyArray<{ id: string; revision?: number }>): { ref: SourceRef; alsoRefs: SourceRef[] } {
  const all = rows.slice(0, MAX_REFS).map((row): SourceRef => ({ table, id: row.id, revision: row.revision ?? null }));
  return { ref: all[0], alsoRefs: all.slice(1) };
}

/** The longest run of consecutive logged days. */
export function longestRun(days: readonly string[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of sorted) {
    const time = Date.parse(`${day}T00:00:00.000Z`);
    run = previous !== null && time - previous === 86_400_000 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = time;
  }
  return best;
}

export function pmddFacts(rows: readonly PmddDayRow[], window: { from: string; to: string }): Array<Fact> {
  const inWindow = rows.filter((row) => row.day >= window.from && row.day <= window.to).sort((a, b) => b.day.localeCompare(a.day));
  if (inWindow.length === 0) return [];
  const facts: Fact[] = [];
  const lines = Object.entries(PMDD_ITEM_WORDS).map(([item, words]) => {
    const counts = new Map<string, number>();
    for (const row of inWindow) counts.set(levelOf(row[item]), (counts.get(levelOf(row[item])) ?? 0) + 1);
    return `${words}: ${LEVEL_ORDER.filter((level) => counts.has(level)).map((level) => `${LEVEL_WORDS[level]} on ${counts.get(level)}`).join(', ')}`;
  });
  const worst = inWindow.filter((row) => Object.keys(PMDD_ITEM_WORDS).some((item) => row[item] === 'SEVERE'));
  const worstDays = worst.map((row) => row.cycle.cycleDay).filter((day): day is number => day !== null).sort((a, b) => a - b);
  const unplaced = worst.length - worstDays.length;
  const worstText = worst.length === 0
    ? 'No day had an item at severe.'
    : `${worst.length} day${worst.length === 1 ? '' : 's'} had at least one item at severe${worstDays.length > 0 ? `, on cycle day${worstDays.length === 1 ? '' : 's'} ${worstDays.join(', ')} (counted only from the periods she recorded)` : ''}${unplaced > 0 ? `; ${unplaced} of them fall before any recorded period, so have no cycle day` : ''}.`;
  const { ref, alsoRefs } = refsOf('PmddDay', inWindow);
  facts.push({
    category: 'CONDITIONS',
    origin: 'SERIES',
    rank: 1,
    domain: 'journey-pmdd',
    kind: 'PMDD_SUMMARY',
    text: `Her own daily PMDD entries from ${window.from} to ${window.to}: ${inWindow.length} day${inWindow.length === 1 ? '' : 's'} logged (the other days were not logged, which is not the same as no symptoms). In her words, ${lines.join('; ')}. ${worstText} These are what she recorded, not a diagnosis.${inWindow.length > MAX_REFS ? ` The newest ${MAX_REFS} entries are referenced.` : ''}`,
    when: inWindow[0].day,
    ref,
    alsoRefs,
    provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
    flags: [],
  });
  for (const row of inWindow.slice(0, NEWEST_DAYS)) {
    const items = Object.entries(PMDD_ITEM_WORDS).map(([item, words]) => `${words} ${LEVEL_WORDS[levelOf(row[item])]}`).join(', ');
    facts.push({
      category: 'CONDITIONS',
      origin: 'SERIES',
      rank: 2,
      domain: 'journey-pmdd',
      kind: 'PMDD_DAY',
      text: `Her PMDD entry for ${row.day}${row.cycle.cycleDay !== null ? ` (cycle day ${row.cycle.cycleDay} from her recorded periods)` : ''}: ${items}.`,
      when: row.day,
      ref: { table: 'PmddDay', id: row.id, revision: row.revision ?? null },
      provenance: provenanceOf(row),
      flags: [],
    });
  }
  return facts;
}

export function bleedingFacts(rows: readonly BleedingDayRow[], window: { from: string; to: string }): Array<Fact> {
  const inWindow = rows.filter((row) => row.day >= window.from && row.day <= window.to).sort((a, b) => b.day.localeCompare(a.day));
  if (inWindow.length === 0) return [];
  const counts = new Map<string, number>();
  for (const row of inWindow) counts.set(row.intensity, (counts.get(row.intensity) ?? 0) + 1);
  const parts = INTENSITY_ORDER.filter((level) => counts.has(level)).map((level) => `${level.toLowerCase()} on ${counts.get(level)}`);
  const { ref, alsoRefs } = refsOf('BleedingDay', inWindow);
  const facts: Fact[] = [{
    category: 'REPRODUCTIVE',
    origin: 'SERIES',
    rank: 1,
    domain: 'journey-bleeding',
    kind: 'BLEEDING_SUMMARY',
    text: `Her own daily bleeding entries from ${window.from} to ${window.to}: ${inWindow.length} day${inWindow.length === 1 ? '' : 's'} logged (${parts.join(', ')}); the longest run of consecutive logged days is ${longestRun(inWindow.map((row) => row.day))}. Days she did not log are unknown, not days without bleeding.${inWindow.length > MAX_REFS ? ` The newest ${MAX_REFS} entries are referenced.` : ''}`,
    when: inWindow[0].day,
    ref,
    alsoRefs,
    provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
    flags: [],
  }];
  for (const row of inWindow.slice(0, NEWEST_DAYS)) {
    facts.push({
      category: 'REPRODUCTIVE',
      origin: 'SERIES',
      rank: 2,
      domain: 'journey-bleeding',
      kind: 'BLEEDING_DAY',
      text: `Her bleeding entry for ${row.day}: ${row.intensity.toLowerCase()}.`,
      when: row.day,
      ref: { table: 'BleedingDay', id: row.id, revision: row.revision ?? null },
      provenance: provenanceOf(row),
      flags: [],
    });
  }
  return facts;
}

const STAGE_WORDS: Record<string, string> = {
  TRACKING: 'tracking her cycle', CONCEIVING: 'planning or trying for a pregnancy', PREGNANT: 'pregnant', PREGNANCY_ENDED: 'her pregnancy has ended',
  POSTPARTUM: 'after the birth', MOTHERHOOD: 'motherhood', PERIMENOPAUSE: 'perimenopause', MENOPAUSE: 'menopause',
};

/** The stage of life she confirmed: its words, the day it began if she said, the day she confirmed it. The record she pointed to as support is never named. */
export function lifeStageFact(current: { stage: string; entryId: string | null; effectiveOn: string | null; confirmedAt: Date | string | null }, provenance: { source?: string; verification?: string; inputChannel?: string } = {}): Fact | null {
  if (!current.entryId || !STAGE_WORDS[current.stage]) return null;
  const confirmed = current.confirmedAt ? new Date(current.confirmedAt).toISOString().slice(0, 10) : null;
  return {
    category: 'PROFILE',
    origin: 'RECORD',
    rank: 1,
    domain: 'journey-life-stage',
    kind: 'LIFE_STAGE',
    text: `The stage of life she confirmed for herself: ${STAGE_WORDS[current.stage]}${current.effectiveOn ? `, from ${current.effectiveOn}` : ''}${confirmed ? ` (she confirmed it on ${confirmed})` : ''}. It is her own statement; FEMME never sets it.`,
    when: current.effectiveOn ?? confirmed,
    ref: { table: 'LifeStageEntry', id: current.entryId, revision: null },
    provenance: provenanceOf(provenance),
    flags: [],
  };
}

/** Her attempts log, as a count and nothing else (plan D4): never a date. Only when she turned the log on herself. */
export function attemptsFact(input: { userId: string; on: boolean; countLast30Days: number }): Fact | null {
  if (!input.on) return null;
  return {
    category: 'REPRODUCTIVE',
    origin: 'DERIVED',
    rank: 2,
    domain: 'journey-attempts',
    kind: 'ATTEMPTS_COUNT',
    text: `She keeps an optional log of days she tried to conceive: ${input.countLast30Days} day${input.countLast30Days === 1 ? '' : 's'} logged in the last 30 days. The days themselves are private and are not shared with FEMME AI.`,
    when: null,
    ref: { table: 'FertilityLogSetting', id: input.userId, revision: null },
    provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
    flags: [],
  };
}

export const JOURNEY_DOMAINS = ['journey-pmdd', 'journey-bleeding', 'journey-life-stage', 'journey-attempts'] as const;

