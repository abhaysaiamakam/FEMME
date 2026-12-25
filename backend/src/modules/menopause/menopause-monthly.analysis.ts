import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput, GoldenCase, JsonObject } from '../findings/analysis-definition.js';
import { when } from '../migraine/migraine-monthly.analysis.js';

export const MENOPAUSE_MONTHLY_KEY = 'menopause-monthly';
export const MENOPAUSE_MONTHLY_TYPE = 'menopause-monthly-summary';

const dated = (prefix: string) => ['At', 'On', 'Precision', 'TimeZone'].map((part) => `${prefix}${part}`);
const COLUMNS = {
  SymptomEntry: ['id', 'termCode', ...dated('started')],
  CycleRecord: ['id', 'periodStart'],
  Measurement: ['id', 'type', 'value', 'unit', ...dated('measured')],
} as const;

const LIMITATIONS = ['ONLY_WHAT_SHE_RECORDED', 'A_MONTH_WITHOUT_A_PERIOD_RECORD_DOES_NOT_MEAN_THERE_WAS_NONE', 'TIMES_OF_DAY_ARE_PLAIN_CLOCK_HOURS', 'NO_COMPARISON_AND_NO_CAUSE', 'NO_STAGE_IS_INFERRED'];
const SYMPTOMS = { HOT_FLUSHES: 'hotFlushes', NIGHT_SWEATS: 'nightSweats', SLEEP_DISTURBANCE: 'disturbedSleep' } as const;
const DAY_MS = 86_400_000;

/** The hour on her clock where the record was made. Plain clock hours, not clinical periods: morning 5 to 11, and so on. */
export function partOfDay(row: JsonObject): 'morning' | 'afternoon' | 'evening' | 'night' | null {
  if (row.startedPrecision !== 'DATETIME') return null;
  const at = row.startedAt as string;
  const instant = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(at) ? at : `${at}Z`);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: (row.startedTimeZone as string | null) ?? 'UTC', hour: '2-digit', hourCycle: 'h23' }).format(instant));
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

interface Month {
  days: Record<(typeof SYMPTOMS)[keyof typeof SYMPTOMS], Set<string>>;
  hotFlushTimes: { morning: number; afternoon: number; evening: number; night: number; noTime: number };
  periodStarts: number;
  cycleLengthsDays: number[];
  weight: Map<string, number[]>;
}

/**
 * Month by month, what she recorded (M10.9; CND-MEN-001, 002, 005, 009, 013). Days with hot flushes, night sweats and
 * disturbed sleep, the time of day of hot-flush records, period starts and cycle lengths, and weights as entered. It
 * compares no months, names no direction and never says which stage she is in. Daily bleeding is not read (M7.4).
 */
export function summariseMenopauseMonths(input: AnalysisRunInput): AnalysisRunOutput {
  const rows = (table: string) => input.tables.find((item) => item.table === table)?.rows ?? [];
  const months = new Map<string, Month>();
  const month = (key: string) => {
    let found = months.get(key);
    if (!found) {
      found = { days: { hotFlushes: new Set(), nightSweats: new Set(), disturbedSleep: new Set() }, hotFlushTimes: { morning: 0, afternoon: 0, evening: 0, night: 0, noTime: 0 }, periodStarts: 0, cycleLengthsDays: [], weight: new Map() };
      months.set(key, found);
    }
    return found;
  };

  let withoutDay = 0;
  for (const row of rows('SymptomEntry')) {
    const name = SYMPTOMS[row.termCode as keyof typeof SYMPTOMS];
    if (!name) continue;
    const date = when(row);
    if (!date?.day) {
      withoutDay += 1;
      continue;
    }
    const entry = month(date.month);
    entry.days[name].add(date.day);
    if (name === 'hotFlushes') entry.hotFlushTimes[partOfDay(row) ?? 'noTime'] += 1;
  }

  const starts = [...new Set(rows('CycleRecord').map((row) => (row.periodStart as string).slice(0, 10)))].sort();
  starts.forEach((start, index) => {
    const entry = month(start.slice(0, 7));
    entry.periodStarts += 1;
    if (index > 0) entry.cycleLengthsDays.push(Math.round((Date.parse(`${start}T00:00:00Z`) - Date.parse(`${starts[index - 1]}T00:00:00Z`)) / DAY_MS));
  });

  for (const row of rows('Measurement')) {
    const date = row.type === 'WEIGHT' ? when(row, 'measured') : null;
    if (!date) continue;
    const weight = month(date.month).weight;
    const unit = row.unit as string;
    weight.set(unit, [...(weight.get(unit) ?? []), Number(row.value)]);
  }

  const common = {
    dataQuality: { months: months.size, symptomRecordsWithoutDay: withoutDay },
    missingInformation: [...(starts.length === 0 ? ['PERIODS'] : []), ...(withoutDay ? ['SYMPTOM_DAY'] : [])],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
  };
  if (months.size === 0) return { ...common, outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'] };

  return {
    ...common,
    outcome: 'RESULT',
    result: {
      months: [...months.keys()].sort().map((key): JsonObject => {
        const entry = months.get(key)!;
        return {
          month: key,
          daysWith: { hotFlushes: entry.days.hotFlushes.size, nightSweats: entry.days.nightSweats.size, disturbedSleep: entry.days.disturbedSleep.size },
          hotFlushRecordsByTime: entry.hotFlushTimes,
          periodStarts: entry.periodStarts,
          cycleLengthsDays: entry.cycleLengthsDays,
          weight: [...entry.weight.keys()].sort().map((unit) => {
            const values = entry.weight.get(unit)!;
            return { unit, readings: values.length, lowest: Math.min(...values), highest: Math.max(...values) };
          }),
        };
      }),
    },
  };
}

/** SYNTHETIC: one hot flush and one period. */
const GOLDEN: GoldenCase = {
  name: 'a flush and a period',
  input: {
    evaluationDate: '2026-03-31',
    findingType: MENOPAUSE_MONTHLY_TYPE,
    subjectKey: '',
    rules: [],
    records: [],
    tables: [
      { table: 'SymptomEntry', fingerprint: 'golden', rows: [{ id: 's', termCode: 'HOT_FLUSHES', startedPrecision: 'DATETIME', startedAt: '2026-03-04T08:00:00', startedOn: null, startedTimeZone: null }] },
      { table: 'CycleRecord', fingerprint: 'golden', rows: [{ id: 'c', periodStart: '2026-03-02' }] },
    ],
  },
  expected: {
    dataQuality: { months: 1, symptomRecordsWithoutDay: 0 },
    missingInformation: [],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
    outcome: 'RESULT',
    result: {
      months: [{
        month: '2026-03', daysWith: { hotFlushes: 1, nightSweats: 0, disturbedSleep: 0 }, hotFlushRecordsByTime: { morning: 1, afternoon: 0, evening: 0, night: 0, noTime: 0 },
        periodStarts: 1, cycleLengthsDays: [], weight: [],
      }],
    },
  },
  expectedInputHash: '881f4800cc641e4c8329d3ef8d5e546b82bb96802159c20686a95f0e5ba0721a',
};

export const MENOPAUSE_MONTHLY_ANALYSIS: AnalysisDefinition = {
  key: MENOPAUSE_MONTHLY_KEY,
  version: 1,
  contentClass: 'ANALYTICAL_OBSERVATION',
  findingTypes: [MENOPAUSE_MONTHLY_TYPE],
  purpose: 'PERSONAL_HEALTH_MANAGEMENT',
  scopes: ['SYMPTOMS', 'REPRODUCTIVE_HEALTH', 'MEASUREMENTS'],
  rules: [],
  async collect(context) {
    await context.readTable('SymptomEntry', { columns: COLUMNS.SymptomEntry });
    await context.readTable('CycleRecord', { columns: COLUMNS.CycleRecord });
    await context.readTable('Measurement', { columns: COLUMNS.Measurement });
  },
  run: summariseMenopauseMonths,
  golden: [GOLDEN],
};
