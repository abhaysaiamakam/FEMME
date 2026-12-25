import { describe, expect, it } from 'vitest';

import type { AnalysisRunInput, JsonObject } from '../../findings/analysis-definition.js';
import { MIGRAINE_MONTHLY_ANALYSIS, summariseMonths } from '../migraine-monthly.analysis.js';

/** SYNTHETIC rows as the findings reader hands them over. */
const headache = (id: string, over: JsonObject): JsonObject => ({
  id, termCode: 'HEADACHE', painScore: null, severity: null, startedAt: null, startedOn: null, startedPrecision: 'DATETIME', startedTimeZone: null, ...over,
});
const input = (rows: JsonObject[]): AnalysisRunInput => ({
  ...MIGRAINE_MONTHLY_ANALYSIS.golden[0].input,
  tables: [
    { table: 'MigraineEpisode', fingerprint: 'x', rows: rows.map((row) => ({ id: `e-${row.id as string}`, symptomEntryId: row.id as string })) },
    { table: 'SymptomEntry', fingerprint: 'x', rows },
  ],
});
const months = (rows: JsonObject[]) => {
  const output = summariseMonths(input(rows));
  return output.outcome === 'RESULT' ? (output.result.months as Array<{ month: string; daysWithAnEpisode: number }>).map((month) => [month.month, month.daysWithAnEpisode]) : [];
};

describe('migraine monthly summary', () => {
  it('reads an instant in the zone it was recorded in, so a night near the end of a month is in her month', () => {
    const late = { startedAt: '2026-03-31T20:00:00' };
    expect(months([headache('a', late)])).toEqual([['2026-03', 1]]);
    expect(months([headache('a', { ...late, startedTimeZone: 'Asia/Kolkata' })])).toEqual([['2026-04', 1]]);
    expect(months([headache('a', { startedAt: '2026-04-01T02:00:00', startedTimeZone: 'America/New_York' })])).toEqual([['2026-03', 1]]);
    // A value that already carries its zone is not given a second one.
    expect(months([headache('a', { startedAt: '2026-03-31T20:00:00+00:00' })])).toEqual([['2026-03', 1]]);
  });

  it('counts what has no month apart, and never a marked record that is no longer a headache', () => {
    const output = summariseMonths(input([headache('a', { startedPrecision: 'UNKNOWN' }), headache('b', { termCode: 'CRAMPS', startedPrecision: 'DAY', startedOn: '2026-03-01' })]));
    expect(output).toMatchObject({ outcome: 'RESULT', dataQuality: { episodes: 1, withoutMonth: 1 }, result: { months: [], notInAnyMonth: 1 } });
  });
});
