import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseConditionPack } from '../../condition-modules/condition-pack.js';
import type { AnalysisRunInput, JsonObject } from '../../findings/analysis-definition.js';
import { THYROID_MONTHLY_ANALYSIS, summariseThyroidMonths } from '../thyroid-monthly.analysis.js';

/** SYNTHETIC rows as the findings reader hands them over. */
const input = (tables: Record<string, JsonObject[]>): AnalysisRunInput => ({
  ...THYROID_MONTHLY_ANALYSIS.golden[0].input,
  tables: Object.entries(tables).map(([table, rows]) => ({ table: table as never, fingerprint: 'x', rows })),
});
const months = (tables: Record<string, JsonObject[]>) => {
  const output = summariseThyroidMonths(input(tables));
  return output.outcome === 'RESULT' ? (output.result.months as Array<Record<string, unknown>>) : [];
};

describe('thyroid monthly summary', () => {
  it('counts doses only of medicines linked to a thyroid record', () => {
    const dose = (id: string, medicationId: string, status: string): JsonObject => ({ id, medicationId, status, takenAt: null, scheduledFor: '2026-05-02T00:00:00', recordedAt: '2026-06-01T00:00:00' });
    const out = months({
      MedicalCondition: [{ id: 't', termVocabulary: 'condition-module', termCode: 'THYROID_CONDITION' }, { id: 'p', termVocabulary: 'condition-module', termCode: 'PCOS' }],
      Medication: [{ id: 'a', conditionId: 't' }, { id: 'b', conditionId: 'p' }],
      MedicationDoseLog: [dose('1', 'a', 'TAKEN'), dose('2', 'a', 'SKIPPED'), dose('3', 'a', 'MISSED'), dose('4', 'b', 'TAKEN')],
    });
    expect(out).toEqual([{ month: '2026-05', doses: { taken: 1, skipped: 1, missed: 1 }, weight: [], daysWithSymptom: {} }]);
  });

  it('counts days per symptom, keeps weight units apart and ignores what is not its own', () => {
    const symptom = (id: string, termCode: string, over: JsonObject = {}): JsonObject => ({ id, termCode, startedPrecision: 'DAY', startedOn: '2026-03-02', ...over });
    const weight = (id: string, value: number, unit: string, type = 'WEIGHT'): JsonObject => ({ id, type, value, unit, measuredPrecision: 'DAY', measuredOn: '2026-03-05' });
    const [march] = months({
      SymptomEntry: [symptom('a', 'FATIGUE'), symptom('b', 'FATIGUE'), symptom('c', 'HAIR_LOSS'), symptom('d', 'CRAMPS'), symptom('e', 'ANXIETY', { startedPrecision: 'MONTH' })],
      Measurement: [weight('1', 62, 'kg'), weight('2', 61, 'kg'), weight('3', 134, '[lb_av]'), weight('4', 70, 'bpm', 'HEART_RATE')],
    });
    expect(march.daysWithSymptom).toEqual({ fatigue: 1, hairLoss: 1 });
    expect(march.weight).toEqual([{ unit: '[lb_av]', readings: 1, lowest: 134, highest: 134 }, { unit: 'kg', readings: 2, lowest: 61, highest: 62 }]);
  });

  it('reads no laboratory result', () => {
    const source = readFileSync(join(import.meta.dirname, '../thyroid-monthly.analysis.ts'), 'utf8');
    expect(source).not.toContain("readTable('LaboratoryResult'");
    expect(THYROID_MONTHLY_ANALYSIS.scopes).not.toContain('LAB_RESULTS');
  });

  it('reads the draft pack as a draft', () => {
    const file = join(import.meta.dirname, '../../../../../docs/clinical-governance/M10.5-thyroid-pack.draft.json');
    expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: 'thyroid', status: 'DRAFT', signOff: null } });
  });
});
