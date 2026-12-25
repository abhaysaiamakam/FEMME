import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput, GoldenCase, JsonObject } from '../findings/analysis-definition.js';
import { when } from '../migraine/migraine-monthly.analysis.js';
import { periodPosition } from './period-position.js';

const COLUMNS = {
  SymptomEntry: ['id', 'termCode', 'painScore', ...['At', 'On', 'Precision', 'TimeZone'].map((part) => `started${part}`)],
  // The answers only she can read are not named, so they never reach an analysis (D3).
  PainDetail: ['id', 'symptomEntryId', 'dailyImpact'],
  CycleRecord: ['id', 'periodStart', 'periodEnd'],
} as const;

const PAIN_CODES = ['PELVIC_PAIN', 'CRAMPS'];
const IMPACTS = ['NONE', 'SOME', 'A_LOT', 'STOPPED_ME'];
const LIMITATIONS = ['ONLY_WHAT_SHE_RECORDED', 'OUTSIDE_A_PERIOD_ONLY_BETWEEN_TWO_RECORDED_PERIODS', 'NO_COMPARISON_AND_NO_CAUSE'];

interface Day {
  position: string;
  impact: number;
  scores: number[];
}

/**
 * Month by month, the days she recorded pelvic pain or cramps (M10.6, M10.7; D4): during, outside or unknown against her
 * periods, her pain scores, and the greatest daily impact she gave. No phase, pattern, comparison or cause. Daily bleeding
 * is not read: M7.4 keeps every analysis away from it.
 */
export function summarisePainMonths(input: AnalysisRunInput): AnalysisRunOutput {
  const rows = (table: string) => input.tables.find((item) => item.table === table)?.rows ?? [];
  const periods = rows('CycleRecord').map((row) => ({ start: (row.periodStart as string).slice(0, 10), end: row.periodEnd ? (row.periodEnd as string).slice(0, 10) : null }));
  const impacts = new Map(rows('PainDetail').map((row) => [row.symptomEntryId as string, IMPACTS.indexOf(row.dailyImpact as string)]));
  const days = new Map<string, Day>();
  let withoutDay = 0;
  for (const row of rows('SymptomEntry')) {
    if (!PAIN_CODES.includes(row.termCode as string)) continue;
    const day = when(row)?.day ?? null;
    if (!day) {
      withoutDay += 1;
      continue;
    }
    const entry = days.get(day) ?? { position: periodPosition(day, periods), impact: -1, scores: [] };
    entry.impact = Math.max(entry.impact, impacts.get(row.id as string) ?? -1);
    if (typeof row.painScore === 'number') entry.scores.push(row.painScore);
    days.set(day, entry);
  }
  const months = [...new Set([...days.keys()].map((day) => day.slice(0, 7)))].sort();
  const common = {
    dataQuality: { painDays: days.size, painRecordsWithoutDay: withoutDay },
    missingInformation: [...(periods.length === 0 ? ['PERIODS'] : []), ...(withoutDay ? ['PAIN_DAY'] : [])],
    limitations: LIMITATIONS,
    uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
  };
  if (months.length === 0) return { ...common, outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'] };
  return {
    ...common,
    outcome: 'RESULT',
    result: {
      months: months.map((month): JsonObject => {
        const inMonth = [...days].filter(([day]) => day.startsWith(month)).map(([, entry]) => entry);
        const scores = inMonth.flatMap((entry) => entry.scores);
        const count = (test: (entry: Day) => boolean) => inMonth.filter(test).length;
        return {
          month,
          painDays: { during: count((e) => e.position === 'DURING'), outside: count((e) => e.position === 'OUTSIDE'), unknown: count((e) => e.position === 'UNKNOWN') },
          painScore: scores.length ? { lowest: Math.min(...scores), highest: Math.max(...scores) } : null,
          daysByImpact: Object.fromEntries(IMPACTS.map((impact, index) => [impact, count((e) => e.impact === index)])),
        };
      }),
    },
  };
}

export const painSummaryKey = (module: 'endometriosis' | 'adenomyosis') => `${module}-monthly`;

/** SYNTHETIC: one pain day between two periods. */
function golden(type: string, hash: string): GoldenCase {
  return {
    name: 'one day between two periods',
    input: {
      evaluationDate: '2026-03-31',
      findingType: type,
      subjectKey: '',
      rules: [],
      records: [],
      tables: [
        { table: 'CycleRecord', fingerprint: 'golden', rows: [{ id: 'a', periodStart: '2026-03-01', periodEnd: '2026-03-04' }, { id: 'b', periodStart: '2026-03-29', periodEnd: null }] },
        { table: 'SymptomEntry', fingerprint: 'golden', rows: [{ id: 's', termCode: 'CRAMPS', painScore: 5, startedPrecision: 'DAY', startedOn: '2026-03-10', startedAt: null, startedTimeZone: null }] },
      ],
    },
    expected: {
      dataQuality: { painDays: 1, painRecordsWithoutDay: 0 },
      missingInformation: [],
      limitations: LIMITATIONS,
      uncertainty: { kind: 'COUNTS_OF_HER_ENTRIES' },
      outcome: 'RESULT',
      result: {
        months: [{
          month: '2026-03', painDays: { during: 0, outside: 1, unknown: 0 }, painScore: { lowest: 5, highest: 5 },
          daysByImpact: { NONE: 0, SOME: 0, A_LOT: 0, STOPPED_ME: 0 },
        }],
      },
    },
    expectedInputHash: hash,
  };
}

function analysis(module: 'endometriosis' | 'adenomyosis', hash: string): AnalysisDefinition {
  const type = `${painSummaryKey(module)}-summary`;
  return {
    key: painSummaryKey(module),
    version: 1,
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: [type],
    purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    scopes: ['SYMPTOMS', 'REPRODUCTIVE_HEALTH'],
    rules: [],
    async collect(context) {
      await context.readTable('SymptomEntry', { columns: COLUMNS.SymptomEntry });
      await context.readTable('PainDetail', { columns: COLUMNS.PainDetail });
      await context.readTable('CycleRecord', { columns: COLUMNS.CycleRecord });
    },
    run: summarisePainMonths,
    golden: [golden(type, hash)],
  };
}

export const PAIN_ANALYSES = {
  endometriosis: () => analysis('endometriosis', 'b42964081aecfbe45b2b928422df2f9b85da2e9cd00d8140aa646d53c6d3fec6'),
  adenomyosis: () => analysis('adenomyosis', '68f559e83bd5e037b2e2b251619de6192558bfa52c93c9d56b9bd333cf52c90e'),
};
