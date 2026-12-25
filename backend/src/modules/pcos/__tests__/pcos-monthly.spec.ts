import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseConditionPack } from '../../condition-modules/condition-pack.js';
import type { AnalysisRunInput, JsonObject } from '../../findings/analysis-definition.js';
import { PCOS_MONTHLY_ANALYSIS, summarisePcosMonths } from '../pcos-monthly.analysis.js';

/** SYNTHETIC rows as the findings reader hands them over. */
const input = (tables: Record<string, JsonObject[]>): AnalysisRunInput => ({
  ...PCOS_MONTHLY_ANALYSIS.golden[0].input,
  tables: Object.entries(tables).map(([table, rows]) => ({ table: table as never, fingerprint: 'x', rows })),
});
const result = (tables: Record<string, JsonObject[]>) => {
  const output = summarisePcosMonths(input(tables));
  return output.outcome === 'RESULT' ? (output.result as { months: Array<Record<string, unknown>> }) : null;
};

describe('PCOS monthly summary', () => {
  it('counts two records of one day as one start, and keeps weights of different units apart', () => {
    const weight = (id: string, value: number, unit: string): JsonObject => ({ id, type: 'WEIGHT', value, unit, measuredPrecision: 'DAY', measuredOn: '2026-03-05' });
    const months = result({ CycleRecord: [{ id: 'a', periodStart: '2026-03-01' }, { id: 'b', periodStart: '2026-03-01' }], Measurement: [weight('1', 61, 'kg'), weight('2', 134, '[lb_av]')] })!.months;
    expect(months).toHaveLength(1);
    expect(months[0]).toMatchObject({ periodStarts: 1, cycleLengthsDays: [], weight: [{ unit: '[lb_av]', readings: 1, lowest: 134 }, { unit: 'kg', readings: 1, lowest: 61 }] });
  });

  it('counts doses only of medicines linked to a PCOS record, by status', () => {
    const months = result({
      MedicalCondition: [{ id: 'p', termVocabulary: 'condition-module', termCode: 'PCOS' }, { id: 'm', termVocabulary: 'condition-module', termCode: 'MIGRAINE' }],
      Medication: [{ id: 'one', conditionId: 'p' }, { id: 'two', conditionId: 'm' }, { id: 'three', conditionId: null }],
      MedicationDoseLog: ['TAKEN', 'SKIPPED', 'MISSED', 'MISSED'].map((status, index): JsonObject => ({ id: `d${index}`, medicationId: 'one', status, takenAt: null, scheduledFor: null, recordedAt: '2026-05-01T00:00:00' }))
        .concat([{ id: 'x', medicationId: 'two', status: 'TAKEN', recordedAt: '2026-05-01T00:00:00' }, { id: 'y', medicationId: 'three', status: 'TAKEN', recordedAt: '2026-05-01T00:00:00' }]),
    })!.months;
    expect(months[0].doses).toEqual({ taken: 1, skipped: 1, missed: 2 });
  });

  it('counts days, not records, and leaves out what has no day', () => {
    const acne = (id: string, over: JsonObject): JsonObject => ({ id, termCode: 'ACNE', startedPrecision: 'DAY', startedOn: '2026-03-02', ...over });
    const months = result({ SymptomEntry: [acne('a', {}), acne('b', {}), acne('c', { startedPrecision: 'MONTH' }), acne('d', { termCode: 'CRAMPS', startedOn: '2026-03-09' }), acne('e', { termCode: 'HAIR_LOSS' })] })!.months;
    expect(months[0].daysRecorded).toEqual({ acne: 1, hairGrowth: 0, hairLoss: 1 });
  });

  it('reads the draft pack as a draft', () => {
    const file = join(import.meta.dirname, '../../../../../docs/clinical-governance/M10.4-pcos-pack.draft.json');
    expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: 'pcos', status: 'DRAFT', signOff: null } });
  });
});
