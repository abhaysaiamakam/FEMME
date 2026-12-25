import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput, GoldenCase, JsonObject } from '../findings/analysis-definition.js';

export const MIGRAINE_MONTHLY_KEY = 'migraine-monthly';
export const MIGRAINE_MONTHLY_TYPE = 'migraine-monthly-summary';

const SYMPTOM_COLUMNS = ['id', 'termCode', 'severity', 'painScore', ...['At', 'On', 'Precision', 'TimeZone'].map((part) => `started${part}`)];
const EPISODE_COLUMNS = ['id', 'symptomEntryId'];

const LIMITATIONS = ['ONLY_EPISODES_SHE_MARKED', 'MONTHS_WITH_NOTHING_RECORDED_ARE_NOT_LISTED', 'NO_COMPARISON_AND_NO_CAUSE'];

/** The month, and the day when one is known, of one of her partial dates. An instant is read where it was recorded. */
export function when(row: JsonObject, prefix = 'started'): { month: string; day: string | null } | null {
  const part = (name: string) => row[`${prefix}${name}`] as string | null;
  const precision = part('Precision');
  if (precision === 'DATETIME') {
    const at = part('At')!;
    // The database writes a UTC time without its zone marker.
    const instant = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(at) ? at : `${at}Z`);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: part('TimeZone') ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
    return { month: day.slice(0, 7), day };
  }
  if (precision === 'DAY') return { month: part('On')!.slice(0, 7), day: part('On')!.slice(0, 10) };
  if (precision === 'MONTH') return { month: part('On')!.slice(0, 7), day: null };
  return null;
}

function median(sorted: number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Counts, per month, of the headaches she marked as episodes (M10.3, D8; CND-MIG-014). It names no direction, compares no
 * months and says nothing about why. A headache set aside as a duplicate never arrives here.
 */
export function summariseMonths(input: AnalysisRunInput): AnalysisRunOutput {
  const rows = (table: string) => input.tables.find((item) => item.table === table)?.rows ?? [];
  const marked = new Set(rows('MigraineEpisode').map((episode) => episode.symptomEntryId as string));
  const headaches = rows('SymptomEntry').filter((row) => marked.has(row.id as string) && row.termCode === 'HEADACHE');
  const without = {
    pain: headaches.filter((row) => row.painScore === null).length,
    severity: headaches.filter((row) => row.severity === null).length,
    month: headaches.filter((row) => when(row) === null).length,
  };
  const common = {
    dataQuality: { episodes: headaches.length, withoutPainScore: without.pain, withoutSeverity: without.severity, withoutMonth: without.month },
    missingInformation: [
      ...(without.pain ? ['PAIN_SCORE'] : []),
      ...(without.severity ? ['SEVERITY'] : []),
      ...(without.month ? ['START_MONTH'] : []),
    ],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
  };
  if (headaches.length === 0) return { ...common, outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'] };

  const months = new Map<string, { rows: JsonObject[]; days: Set<string> }>();
  for (const row of headaches) {
    const date = when(row);
    if (!date) continue;
    const month = months.get(date.month) ?? { rows: [], days: new Set<string>() };
    month.rows.push(row);
    if (date.day) month.days.add(date.day);
    months.set(date.month, month);
  }
  return {
    ...common,
    outcome: 'RESULT',
    result: {
      notInAnyMonth: without.month,
      months: [...months.keys()].sort().map((key) => {
        const { rows: inMonth, days } = months.get(key)!;
        const scores = inMonth.flatMap((row) => (typeof row.painScore === 'number' ? [row.painScore] : [])).sort((a, b) => a - b);
        const severity: Record<string, number> = {};
        for (const row of inMonth) {
          const level = (row.severity as string | null) ?? 'NOT_RECORDED';
          severity[level] = (severity[level] ?? 0) + 1;
        }
        return {
          month: key,
          episodes: inMonth.length,
          daysWithAnEpisode: days.size,
          pain: scores.length
            ? { lowest: scores[0], median: median(scores), highest: scores[scores.length - 1], notRecorded: inMonth.length - scores.length }
            : { lowest: null, median: null, highest: null, notRecorded: inMonth.length },
          severity,
        };
      }),
    },
  };
}

/** SYNTHETIC: two marked headaches in one month (one without a score) and one unmarked. */
const headache = (id: string, on: string, painScore: number | null, severity: string | null): JsonObject => ({
  id, termCode: 'HEADACHE', painScore, severity, startedAt: null, startedOn: on, startedPrecision: 'DAY', startedTimeZone: null,
});
const GOLDEN: GoldenCase = {
  name: 'two marked, one not',
  input: {
    evaluationDate: '2026-03-31',
    findingType: MIGRAINE_MONTHLY_TYPE,
    subjectKey: '',
    rules: [],
    records: [],
    tables: [
      { table: 'MigraineEpisode', fingerprint: 'golden', rows: [{ id: 'e1', symptomEntryId: 's1' }, { id: 'e2', symptomEntryId: 's2' }] },
      { table: 'SymptomEntry', fingerprint: 'golden', rows: [headache('s1', '2026-03-02', 6, 'SEVERE'), headache('s2', '2026-03-02', null, null), headache('s3', '2026-03-09', 3, 'MILD')] },
    ],
  },
  expected: {
    dataQuality: { episodes: 2, withoutPainScore: 1, withoutSeverity: 1, withoutMonth: 0 },
    missingInformation: ['PAIN_SCORE', 'SEVERITY'],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
    outcome: 'RESULT',
    result: {
      notInAnyMonth: 0,
      months: [{ month: '2026-03', episodes: 2, daysWithAnEpisode: 1, pain: { lowest: 6, median: 6, highest: 6, notRecorded: 1 }, severity: { SEVERE: 1, NOT_RECORDED: 1 } }],
    },
  },
  expectedInputHash: '19a6fc2f1b94d8a90fe45db584524df97eeb964586ec9401478161ccbde4fca9',
};

export const MIGRAINE_MONTHLY_ANALYSIS: AnalysisDefinition = {
  key: MIGRAINE_MONTHLY_KEY,
  version: 1,
  contentClass: 'ANALYTICAL_OBSERVATION',
  findingTypes: [MIGRAINE_MONTHLY_TYPE],
  purpose: 'PERSONAL_HEALTH_MANAGEMENT',
  scopes: ['SYMPTOMS'],
  rules: [],
  async collect(context) {
    await context.readTable('MigraineEpisode', { columns: EPISODE_COLUMNS });
    await context.readTable('SymptomEntry', { columns: SYMPTOM_COLUMNS });
  },
  run: summariseMonths,
  golden: [GOLDEN],
};
