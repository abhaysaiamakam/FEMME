import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput, GoldenCase, JsonObject } from '../findings/analysis-definition.js';
import { when } from '../migraine/migraine-monthly.analysis.js';

export const THYROID_MONTHLY_KEY = 'thyroid-monthly';
export const THYROID_MONTHLY_TYPE = 'thyroid-monthly-summary';

const dated = (prefix: string) => ['At', 'On', 'Precision', 'TimeZone'].map((part) => `${prefix}${part}`);
const COLUMNS = {
  MedicalCondition: ['id', 'termVocabulary', 'termCode'],
  Medication: ['id', 'conditionId'],
  MedicationDoseLog: ['id', 'medicationId', 'status', 'takenAt', 'scheduledFor', 'recordedAt'],
  Measurement: ['id', 'type', 'value', 'unit', ...dated('measured')],
  SymptomEntry: ['id', 'termCode', ...dated('started')],
} as const;

const LIMITATIONS = ['ONLY_WHAT_SHE_RECORDED', 'DOSES_ARE_OF_MEDICINES_LINKED_TO_HER_THYROID_RECORD', 'NO_COMPARISON_AND_NO_CAUSE', 'LABORATORY_RESULTS_ARE_NOT_SUMMARISED'];
const SYMPTOMS = { FATIGUE: 'fatigue', LOW_ENERGY: 'lowEnergy', LOW_MOOD: 'lowMood', ANXIETY: 'anxiety', WEIGHT_CHANGE: 'weightChange', HAIR_LOSS: 'hairLoss', SLEEP_DISTURBANCE: 'disturbedSleep' } as const;

interface Month {
  doses: { taken: number; skipped: number; missed: number };
  weight: Map<string, number[]>;
  days: Map<string, Set<string>>;
}

/**
 * Month by month, what she recorded (M10.5; CND-THY-004, 008, 010): doses of her linked medicines, weight as entered and
 * days with each symptom. No laboratory value is read, so none can be judged; no months are compared.
 */
export function summariseThyroidMonths(input: AnalysisRunInput): AnalysisRunOutput {
  const rows = (table: string) => input.tables.find((item) => item.table === table)?.rows ?? [];
  const months = new Map<string, Month>();
  const month = (key: string) => {
    let found = months.get(key);
    if (!found) {
      found = { doses: { taken: 0, skipped: 0, missed: 0 }, weight: new Map(), days: new Map() };
      months.set(key, found);
    }
    return found;
  };

  const conditions = new Set(rows('MedicalCondition').filter((row) => row.termVocabulary === 'condition-module' && row.termCode === 'THYROID_CONDITION').map((row) => row.id as string));
  const medicines = new Set(rows('Medication').filter((row) => conditions.has(row.conditionId as string)).map((row) => row.id as string));
  for (const row of rows('MedicationDoseLog')) {
    if (!medicines.has(row.medicationId as string)) continue;
    const at = (row.takenAt ?? row.scheduledFor ?? row.recordedAt) as string;
    const status = (row.status as string).toLowerCase();
    if (status === 'taken' || status === 'skipped' || status === 'missed') month(at.slice(0, 7)).doses[status] += 1;
  }

  for (const row of rows('Measurement')) {
    const date = row.type === 'WEIGHT' ? when(row, 'measured') : null;
    if (!date) continue;
    const weight = month(date.month).weight;
    const unit = row.unit as string;
    weight.set(unit, [...(weight.get(unit) ?? []), Number(row.value)]);
  }

  for (const row of rows('SymptomEntry')) {
    const name = SYMPTOMS[row.termCode as keyof typeof SYMPTOMS];
    const date = name ? when(row) : null;
    if (!name || !date?.day) continue;
    const days = month(date.month).days;
    days.set(name, (days.get(name) ?? new Set()).add(date.day));
  }

  const common = {
    dataQuality: { months: months.size },
    missingInformation: [
      ...(medicines.size === 0 ? ['LINKED_MEDICINES'] : []),
      ...(rows('Measurement').every((row) => row.type !== 'WEIGHT') ? ['WEIGHT'] : []),
    ],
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
          doses: entry.doses,
          weight: [...entry.weight.keys()].sort().map((unit) => {
            const values = entry.weight.get(unit)!;
            return { unit, readings: values.length, lowest: Math.min(...values), highest: Math.max(...values) };
          }),
          daysWithSymptom: Object.fromEntries([...entry.days.keys()].sort().map((name) => [name, entry.days.get(name)!.size])),
        };
      }),
    },
  };
}

/** SYNTHETIC: one linked dose and one tired day. */
const GOLDEN: GoldenCase = {
  name: 'a dose and a symptom',
  input: {
    evaluationDate: '2026-03-31',
    findingType: THYROID_MONTHLY_TYPE,
    subjectKey: '',
    rules: [],
    records: [],
    tables: [
      { table: 'MedicalCondition', fingerprint: 'golden', rows: [{ id: 'c', termVocabulary: 'condition-module', termCode: 'THYROID_CONDITION' }] },
      { table: 'Medication', fingerprint: 'golden', rows: [{ id: 'm', conditionId: 'c' }] },
      { table: 'MedicationDoseLog', fingerprint: 'golden', rows: [{ id: 'd', medicationId: 'm', status: 'TAKEN', takenAt: '2026-03-02T07:00:00', scheduledFor: null, recordedAt: '2026-03-02T07:00:00' }] },
      { table: 'SymptomEntry', fingerprint: 'golden', rows: [{ id: 's', termCode: 'FATIGUE', startedPrecision: 'DAY', startedOn: '2026-03-04', startedAt: null, startedTimeZone: null }] },
    ],
  },
  expected: {
    dataQuality: { months: 1 },
    missingInformation: ['WEIGHT'],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
    outcome: 'RESULT',
    result: { months: [{ month: '2026-03', doses: { taken: 1, skipped: 0, missed: 0 }, weight: [], daysWithSymptom: { fatigue: 1 } }] },
  },
  expectedInputHash: '683e9a77fc04f5b49909839eaedfa10af12bc95e31b54c61511ad1ad23c11fcb',
};

export const THYROID_MONTHLY_ANALYSIS: AnalysisDefinition = {
  key: THYROID_MONTHLY_KEY,
  version: 1,
  contentClass: 'ANALYTICAL_OBSERVATION',
  findingTypes: [THYROID_MONTHLY_TYPE],
  purpose: 'PERSONAL_HEALTH_MANAGEMENT',
  scopes: ['SYMPTOMS', 'MEASUREMENTS', 'MEDICATIONS', 'CONDITIONS'],
  rules: [],
  async collect(context) {
    await context.readTable('MedicalCondition', { columns: COLUMNS.MedicalCondition });
    await context.readTable('Medication', { columns: COLUMNS.Medication });
    await context.readTable('MedicationDoseLog', { columns: COLUMNS.MedicationDoseLog });
    await context.readTable('Measurement', { columns: COLUMNS.Measurement });
    await context.readTable('SymptomEntry', { columns: COLUMNS.SymptomEntry });
  },
  run: summariseThyroidMonths,
  golden: [GOLDEN],
};
