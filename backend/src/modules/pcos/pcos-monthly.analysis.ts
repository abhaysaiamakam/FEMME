import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput, GoldenCase, JsonObject } from '../findings/analysis-definition.js';
import { when } from '../migraine/migraine-monthly.analysis.js';

export const PCOS_MONTHLY_KEY = 'pcos-monthly';
export const PCOS_MONTHLY_TYPE = 'pcos-monthly-summary';

const dated = (prefix: string) => ['At', 'On', 'Precision', 'TimeZone'].map((part) => `${prefix}${part}`);
const COLUMNS = {
  MedicalCondition: ['id', 'termVocabulary', 'termCode'],
  Medication: ['id', 'conditionId'],
  MedicationDoseLog: ['id', 'medicationId', 'status', 'takenAt', 'scheduledFor', 'recordedAt'],
  CycleRecord: ['id', 'periodStart'],
  Measurement: ['id', 'type', 'value', 'unit', ...dated('measured')],
  SymptomEntry: ['id', 'termCode', ...dated('started')],
} as const;

const LIMITATIONS = ['ONLY_WHAT_SHE_RECORDED', 'A_LONG_CYCLE_MAY_BE_A_PERIOD_NOT_RECORDED', 'DOSES_ARE_OF_MEDICINES_LINKED_TO_HER_PCOS_RECORD', 'NO_COMPARISON_AND_NO_CAUSE'];
const SKIN_HAIR = { ACNE: 'acne', HAIR_GROWTH: 'hairGrowth', HAIR_LOSS: 'hairLoss' } as const;
const DAY_MS = 86_400_000;

interface Month {
  periodStarts: number;
  cycleLengthsDays: number[];
  weight: Map<string, number[]>;
  days: Record<(typeof SKIN_HAIR)[keyof typeof SKIN_HAIR], Set<string>>;
  doses: { taken: number; skipped: number; missed: number };
}

/**
 * What she recorded, month by month (M10.4; CND-PCOS-002, 012, 018, 021). Counts, lengths and weights as entered. It
 * compares no months, names no direction, applies no cut-off and gives no score, index or advice.
 */
export function summarisePcosMonths(input: AnalysisRunInput): AnalysisRunOutput {
  const rows = (table: string) => input.tables.find((item) => item.table === table)?.rows ?? [];
  const months = new Map<string, Month>();
  const month = (key: string) => {
    let found = months.get(key);
    if (!found) {
      found = { periodStarts: 0, cycleLengthsDays: [], weight: new Map(), days: { acne: new Set(), hairGrowth: new Set(), hairLoss: new Set() }, doses: { taken: 0, skipped: 0, missed: 0 } };
      months.set(key, found);
    }
    return found;
  };

  const starts = [...new Set(rows('CycleRecord').map((row) => (row.periodStart as string).slice(0, 10)))].sort();
  const lengths: number[] = [];
  starts.forEach((start, index) => {
    const entry = month(start.slice(0, 7));
    entry.periodStarts += 1;
    if (index === 0) return;
    const length = Math.round((Date.parse(`${start}T00:00:00Z`) - Date.parse(`${starts[index - 1]}T00:00:00Z`)) / DAY_MS);
    entry.cycleLengthsDays.push(length);
    lengths.push(length);
  });

  let weightsWithoutMonth = 0;
  for (const row of rows('Measurement')) {
    if (row.type !== 'WEIGHT') continue;
    const date = when(row, 'measured');
    if (!date) {
      weightsWithoutMonth += 1;
      continue;
    }
    const weight = month(date.month).weight;
    const unit = row.unit as string;
    weight.set(unit, [...(weight.get(unit) ?? []), Number(row.value)]);
  }

  for (const row of rows('SymptomEntry')) {
    const key = SKIN_HAIR[row.termCode as keyof typeof SKIN_HAIR];
    const date = key ? when(row) : null;
    if (key && date?.day) month(date.month).days[key].add(date.day);
  }

  const conditions = new Set(rows('MedicalCondition').filter((row) => row.termVocabulary === 'condition-module' && row.termCode === 'PCOS').map((row) => row.id as string));
  const medicines = new Set(rows('Medication').filter((row) => conditions.has(row.conditionId as string)).map((row) => row.id as string));
  for (const row of rows('MedicationDoseLog')) {
    if (!medicines.has(row.medicationId as string)) continue;
    const at = (row.takenAt ?? row.scheduledFor ?? row.recordedAt) as string;
    const status = (row.status as string).toLowerCase();
    if (status === 'taken' || status === 'skipped' || status === 'missed') month(at.slice(0, 7)).doses[status] += 1;
  }

  const common = {
    dataQuality: { months: months.size, cycleLengths: lengths.length, weightsWithoutMonth },
    missingInformation: [
      ...(starts.length === 0 ? ['PERIODS'] : []),
      ...(rows('Measurement').every((row) => row.type !== 'WEIGHT') ? ['WEIGHT'] : []),
      ...(medicines.size === 0 ? ['LINKED_MEDICINES'] : []),
    ],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
  };
  if (months.size === 0) return { ...common, outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'] };

  return {
    ...common,
    outcome: 'RESULT',
    result: {
      cycleLengthsDays: lengths.length ? { count: lengths.length, shortest: Math.min(...lengths), longest: Math.max(...lengths) } : null,
      months: [...months.keys()].sort().map((key): JsonObject => {
        const entry = months.get(key)!;
        return {
          month: key,
          periodStarts: entry.periodStarts,
          cycleLengthsDays: entry.cycleLengthsDays,
          weight: [...entry.weight.keys()].sort().map((unit) => {
            const values = entry.weight.get(unit)!;
            return { unit, readings: values.length, lowest: Math.min(...values), highest: Math.max(...values) };
          }),
          daysRecorded: { acne: entry.days.acne.size, hairGrowth: entry.days.hairGrowth.size, hairLoss: entry.days.hairLoss.size },
          doses: entry.doses,
        };
      }),
    },
  };
}

/** SYNTHETIC: two periods, one weight. */
const GOLDEN: GoldenCase = {
  name: 'two periods and a weight',
  input: {
    evaluationDate: '2026-03-31',
    findingType: PCOS_MONTHLY_TYPE,
    subjectKey: '',
    rules: [],
    records: [],
    tables: [
      { table: 'CycleRecord', fingerprint: 'golden', rows: [{ id: 'c1', periodStart: '2026-01-30' }, { id: 'c2', periodStart: '2026-03-03' }] },
      { table: 'Measurement', fingerprint: 'golden', rows: [{ id: 'm1', type: 'WEIGHT', value: 60.5, unit: 'kg', measuredPrecision: 'DAY', measuredOn: '2026-03-05', measuredAt: null, measuredTimeZone: null }] },
    ],
  },
  expected: {
    dataQuality: { months: 2, cycleLengths: 1, weightsWithoutMonth: 0 },
    missingInformation: ['LINKED_MEDICINES'],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
    outcome: 'RESULT',
    result: {
      cycleLengthsDays: { count: 1, shortest: 32, longest: 32 },
      months: [
        { month: '2026-01', periodStarts: 1, cycleLengthsDays: [], weight: [], daysRecorded: { acne: 0, hairGrowth: 0, hairLoss: 0 }, doses: { taken: 0, skipped: 0, missed: 0 } },
        { month: '2026-03', periodStarts: 1, cycleLengthsDays: [32], weight: [{ unit: 'kg', readings: 1, lowest: 60.5, highest: 60.5 }], daysRecorded: { acne: 0, hairGrowth: 0, hairLoss: 0 }, doses: { taken: 0, skipped: 0, missed: 0 } },
      ],
    },
  },
  expectedInputHash: 'dbb7adf309a71a42e35c7224eed8b3c4e0b2bc8159b685fca7c9766b659bde36',
};

export const PCOS_MONTHLY_ANALYSIS: AnalysisDefinition = {
  key: PCOS_MONTHLY_KEY,
  version: 1,
  contentClass: 'ANALYTICAL_OBSERVATION',
  findingTypes: [PCOS_MONTHLY_TYPE],
  purpose: 'PERSONAL_HEALTH_MANAGEMENT',
  scopes: ['SYMPTOMS', 'REPRODUCTIVE_HEALTH', 'MEASUREMENTS', 'MEDICATIONS', 'CONDITIONS'],
  rules: [],
  async collect(context) {
    await context.readTable('MedicalCondition', { columns: COLUMNS.MedicalCondition });
    await context.readTable('Medication', { columns: COLUMNS.Medication });
    await context.readTable('MedicationDoseLog', { columns: COLUMNS.MedicationDoseLog });
    await context.readTable('CycleRecord', { columns: COLUMNS.CycleRecord });
    await context.readTable('Measurement', { columns: COLUMNS.Measurement });
    await context.readTable('SymptomEntry', { columns: COLUMNS.SymptomEntry });
  },
  run: summarisePcosMonths,
  golden: [GOLDEN],
};
