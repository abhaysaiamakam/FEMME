/**
 * SYNTHETIC inputs for the analyses, generated from a seed (M11.4). Richer than the golden cases: every branch of every
 * summary is reached, including records that are left out. The baseline is taken over these, so changing this file
 * invalidates it: add a new generator rather than editing these.
 */
import { MENOPAUSE_MONTHLY_ANALYSIS } from '../../menopause/menopause-monthly.analysis.js';
import { MIGRAINE_MONTHLY_ANALYSIS } from '../../migraine/migraine-monthly.analysis.js';
import { PAIN_ANALYSES } from '../../pain/pain-monthly.analysis.js';
import { PCOS_MONTHLY_ANALYSIS } from '../../pcos/pcos-monthly.analysis.js';
import { THYROID_MONTHLY_ANALYSIS } from '../../thyroid/thyroid-monthly.analysis.js';
import type { AnalysisDefinition, AnalysisRunInput, JsonObject } from '../analysis-definition.js';

export const SEEDS = [1, 2, 3, 4, 5];

function random(seed: number) {
  let state = seed * 2654435761;
  return (bound: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * bound);
  };
}

const day = (offset: number) => new Date(Date.UTC(2025, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
const list = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

export function sampleTables(seed: number): Record<string, JsonObject[]> {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[next(items.length)];
  const dated = (prefix: string): JsonObject => {
    const precision = pick(['DAY', 'DAY', 'DATETIME', 'MONTH', 'UNKNOWN']);
    const on = day(next(150));
    return {
      [`${prefix}Precision`]: precision,
      [`${prefix}At`]: precision === 'DATETIME' ? `${on}T${String(next(24)).padStart(2, '0')}:30:00` : null,
      [`${prefix}On`]: precision === 'DAY' ? on : precision === 'MONTH' ? `${on.slice(0, 7)}-01` : null,
      [`${prefix}TimeZone`]: pick([null, 'Asia/Kolkata', 'Etc/GMT+12']),
    };
  };
  const codes = ['HEADACHE', 'ACNE', 'HAIR_GROWTH', 'HAIR_LOSS', 'FATIGUE', 'LOW_MOOD', 'ANXIETY', 'PELVIC_PAIN', 'CRAMPS', 'HOT_FLUSHES', 'NIGHT_SWEATS', 'SLEEP_DISTURBANCE', 'NAUSEA'];
  const symptoms = list(60, (i): JsonObject => ({ id: `s${i}`, termCode: pick(codes), severity: pick([null, 'MILD', 'SEVERE']), painScore: pick([null, 2, 5, 9]), ...dated('started') }));
  const starts = list(7, (i) => day(i * 28 + next(5)));
  const cycles = starts.map((start, i): JsonObject => ({ id: `c${i}`, periodStart: start, periodEnd: next(3) === 0 ? null : day(i * 28 + 8) }));
  // two records of one start count once
  cycles.push({ id: 'c-twin', periodStart: starts[2], periodEnd: null });
  const conditions = ['PCOS', 'THYROID_CONDITION', 'MIGRAINE'].map((termCode, i): JsonObject => ({ id: `k${i}`, termVocabulary: 'condition-module', termCode }));
  const medications = list(5, (i): JsonObject => ({ id: `m${i}`, conditionId: pick(['k0', 'k1', 'k2', null]) }));
  const doses = list(30, (i): JsonObject => {
    const at = `${day(next(150))}T08:00:00`;
    return { id: `d${i}`, medicationId: `m${next(5)}`, status: pick(['TAKEN', 'SKIPPED', 'MISSED', 'PLANNED']), takenAt: pick([at, null]), scheduledFor: pick([at, null]), recordedAt: at };
  });
  const measurements = list(24, (i): JsonObject => ({ id: `w${i}`, type: pick(['WEIGHT', 'WEIGHT', 'HEART_RATE']), value: 50 + next(30), unit: pick(['kg', '[lb_av]']), ...dated('measured') }));
  return {
    SymptomEntry: symptoms,
    CycleRecord: cycles,
    MedicalCondition: conditions,
    Medication: medications,
    MedicationDoseLog: doses,
    Measurement: measurements,
    MigraineEpisode: symptoms.filter((row) => row.termCode === 'HEADACHE').filter(() => next(3) !== 0).map((row, i): JsonObject => ({ id: `e${i}`, symptomEntryId: row.id as string })),
    PainDetail: symptoms.filter((row) => row.termCode === 'PELVIC_PAIN' || row.termCode === 'CRAMPS').filter(() => next(2) === 0).map((row, i): JsonObject => ({ id: `p${i}`, symptomEntryId: row.id as string, dailyImpact: pick(['NONE', 'SOME', 'A_LOT', 'STOPPED_ME', null]) })),
  };
}

export function sampleInput(findingType: string, tables: readonly string[], seed: number): AnalysisRunInput {
  const all = sampleTables(seed);
  return {
    evaluationDate: '2025-06-30',
    findingType,
    subjectKey: '',
    rules: [],
    records: [],
    tables: tables.map((table) => ({ table: table as never, fingerprint: `sample-${seed}`, rows: all[table] ?? [] })),
  };
}

/** The empty case of each, which must answer "not enough" rather than zero. */
export function emptyInput(findingType: string, tables: readonly string[]): AnalysisRunInput {
  return { ...sampleInput(findingType, tables, 1), tables: tables.map((table) => ({ table: table as never, fingerprint: 'empty', rows: [] })) };
}

export const LOCAL: AnalysisDefinition[] = [PCOS_MONTHLY_ANALYSIS, MIGRAINE_MONTHLY_ANALYSIS, THYROID_MONTHLY_ANALYSIS, PAIN_ANALYSES.endometriosis(), PAIN_ANALYSES.adenomyosis(), MENOPAUSE_MONTHLY_ANALYSIS];
export async function collected(definition: AnalysisDefinition): Promise<string[]> {
  const read: string[] = [];
  await definition.collect({ readRecord: async () => null, readTable: async (table) => (read.push(table), { table, fingerprint: 'x', rows: [] }) }, { findingType: definition.findingTypes[0], subjectKey: '' });
  return read;
}

