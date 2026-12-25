import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { definitionProblems, sectionsOf } from '../../condition-modules/condition-definitions.js';
import { parseConditionPack } from '../../condition-modules/condition-pack.js';
import type { AnalysisRunInput, JsonObject } from '../../findings/analysis-definition.js';
import { MENOPAUSE_DEFINITION } from '../menopause-definition.js';
import { MENOPAUSE_MONTHLY_ANALYSIS, summariseMenopauseMonths } from '../menopause-monthly.analysis.js';

describe('perimenopause and menopause module (M10.9)', () => {
  it('is a valid definition that shows no laboratory section of its own and no journal', () => {
    expect(definitionProblems([MENOPAUSE_DEFINITION])).toEqual([]);
    expect(MENOPAUSE_DEFINITION.labTestCodes).toEqual([]);
    expect(sectionsOf(MENOPAUSE_DEFINITION)).not.toContain('hydration');
  });

  it('reads the draft pack as a draft', () => {
    const file = join(import.meta.dirname, '../../../../../docs/clinical-governance/M10.9-menopause-pack.draft.json');
    expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: 'menopause', status: 'DRAFT', signOff: null } });
  });
});

/** SYNTHETIC rows as the findings reader hands them over. */
const input = (tables: Record<string, JsonObject[]>): AnalysisRunInput => ({
  ...MENOPAUSE_MONTHLY_ANALYSIS.golden[0].input,
  tables: Object.entries(tables).map(([table, rows]) => ({ table: table as never, fingerprint: 'x', rows })),
});
const months = (tables: Record<string, JsonObject[]>) => {
  const output = summariseMenopauseMonths(input(tables));
  return output.outcome === 'RESULT' ? (output.result.months as Array<Record<string, unknown>>) : [];
};
const flush = (id: string, at: string, over: JsonObject = {}): JsonObject => ({ id, termCode: 'HOT_FLUSHES', startedPrecision: 'DATETIME', startedAt: at, startedTimeZone: null, ...over });

describe('menopause monthly summary', () => {
  it('puts each record in a part of her day, by the clock where it was made, at every edge', () => {
    const [march] = months({ SymptomEntry: ['04:59', '05:00', '11:59', '12:00', '16:59', '17:00', '21:59', '22:00', '00:00'].map((time, index) => flush(`f${index}`, `2026-03-10T${time}:00`)) });
    expect(march.hotFlushRecordsByTime).toEqual({ morning: 2, afternoon: 2, evening: 2, night: 3, noTime: 0 });
    expect(months({ SymptomEntry: [flush('a', '2026-03-10T20:00:00', { startedTimeZone: 'Asia/Kolkata' })] })[0].hotFlushRecordsByTime).toMatchObject({ night: 1 });
  });

  it('counts days per symptom and keeps a day without a time', () => {
    const day = (id: string, termCode: string): JsonObject => ({ id, termCode, startedPrecision: 'DAY', startedOn: '2026-03-02' });
    const output = summariseMenopauseMonths(input({ SymptomEntry: [day('a', 'HOT_FLUSHES'), day('b', 'HOT_FLUSHES'), day('c', 'NIGHT_SWEATS'), day('d', 'SLEEP_DISTURBANCE'), day('e', 'CRAMPS'), { id: 'f', termCode: 'NIGHT_SWEATS', startedPrecision: 'UNKNOWN' }] }));
    expect(output).toMatchObject({ dataQuality: { symptomRecordsWithoutDay: 1 }, missingInformation: ['PERIODS', 'SYMPTOM_DAY'] });
    expect(output.outcome === 'RESULT' && (output.result.months as unknown[])[0]).toMatchObject({ daysWith: { hotFlushes: 1, nightSweats: 1, disturbedSleep: 1 }, hotFlushRecordsByTime: { noTime: 2 } });
  });

  it('gives each cycle length to the month the later period started, once per day', () => {
    const out = months({ CycleRecord: [{ id: 'a', periodStart: '2025-10-01' }, { id: 'b', periodStart: '2026-01-29' }, { id: 'c', periodStart: '2026-01-29' }] });
    expect(out.map((month) => [month.month, month.periodStarts, month.cycleLengthsDays])).toEqual([['2025-10', 1, []], ['2026-01', 1, [120]]]);
  });

  it('keeps weight units apart and reads nothing of daily bleeding', async () => {
    const weight = (id: string, value: number, unit: string, type = 'WEIGHT'): JsonObject => ({ id, type, value, unit, measuredPrecision: 'DAY', measuredOn: '2026-03-05' });
    expect(months({ Measurement: [weight('1', 62, 'kg'), weight('2', 61, 'kg'), weight('3', 134, '[lb_av]'), weight('4', 70, 'bpm', 'HEART_RATE')] })[0].weight).toEqual([
      { unit: '[lb_av]', readings: 1, lowest: 134, highest: 134 }, { unit: 'kg', readings: 2, lowest: 61, highest: 62 },
    ]);
    const read: string[] = [];
    await MENOPAUSE_MONTHLY_ANALYSIS.collect({ readRecord: async () => null, readTable: async (table) => (read.push(table), { table, fingerprint: 'x', rows: [] }) }, { findingType: 'x', subjectKey: '' });
    expect(read.sort()).toEqual(['CycleRecord', 'Measurement', 'SymptomEntry']);
  });
});
