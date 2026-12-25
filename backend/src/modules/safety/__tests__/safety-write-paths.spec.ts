import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { BleedingDaysController } from '../../bleeding-days/bleeding-days.controller.js';
import { CycleRecordsController } from '../../cycle-records/cycle-records.controller.js';
import { MeasurementsController } from '../../measurements/measurements.controller.js';
import { MigraineController } from '../../migraine/migraine.controller.js';
import { SymptomEntriesController } from '../../symptom-entries/symptom-entries.controller.js';
import { SAFETY_KIND } from '../safety.interceptor.js';
import { checkedRecords, combine } from '../safety-records.js';

const src = join(import.meta.dirname, '../../..');
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : sources(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
const naming = (pattern: RegExp) => sources(src).filter((file) => pattern.test(readFileSync(file, 'utf8'))).map((file) => file.slice(src.length + 1)).sort();

/** M3.4 stage B: no way of writing a checked record may skip the safety check. */
describe('every write of a checked record is checked', () => {
  it('only these services write the four tables', () => {
    expect(naming(/\.(symptomEntry|measurement|cycleRecord|bleedingDay)\.(create|createMany|createManyAndReturn|upsert|update|updateMany)\(|(INSERT INTO|UPDATE) "(SymptomEntry|Measurement|CycleRecord|BleedingDay)"/)).toEqual([
      'modules/bleeding-days/bleeding-days.service.ts',
      'modules/cycle-records/cycle-records.service.ts',
      'modules/measurements/measurements.service.ts',
      'modules/symptom-entries/symptom-entries.service.ts',
    ]);
  });

  it('only their own controllers call them', () => {
    expect(naming(/(BleedingDaysService|CycleRecordsService|MeasurementsService|SymptomEntriesService)\b/).filter((file) => !/\/(bleeding-days|cycle-records|measurements|symptom-entries)\//.test(file))).toEqual([
      // H2: the demonstration loader (H2) writes made-up history through this service directly; the safety check is a route answer shown to a person, and a seeding run shows it to nobody
      'cli/demo-women.ts',
      // M13.5: a confirmed conversational draft is made by the same services; its confirm gives the same safety check (tested in ai-logging)
      'modules/ai-logging/ai-drafts.service.ts',
      // M13.9: FEMME AI's condition-journey contributors only list her bleeding days through the service, as the owner; nothing is written
      'modules/ai-orchestrator/ai-journey-contributors.ts',
      // M10.3: logging an episode writes a headache through the symptom service; its route is checked below.
      'modules/migraine/migraine-episodes.service.ts',
      // M14.4: the proactive engine's providers only list her own open symptoms and periods, through the service, as the owner; nothing is written
      'modules/proactive/providers/predictions.provider.ts',
      'modules/proactive/providers/records.provider.ts',
      // M9.3: the report assembly only lists her symptoms through the service, as the owner, for a printed history; nothing is written
      'modules/reports/report-assembly.service.ts',
    ]);
  });

  it('the migraine route that writes a headache is marked, and is the only one that does', () => {
    expect(Reflect.getMetadata(SAFETY_KIND, Object.getOwnPropertyDescriptor(MigraineController.prototype, 'log')!.value)).toBe('SYMPTOM');
    // H2: the demonstration loader seeds made-up symptoms directly (see above)
    expect(naming(/\.createSymptom\(/)).toEqual(['cli/demo-women.ts', 'modules/ai-logging/ai-drafts.service.ts', 'modules/migraine/migraine-episodes.service.ts', 'modules/symptom-entries/symptom-entries.controller.ts']);
    // M13.10: a confirmed conversational draft of a headache with the migraine page's details is logged the same way, and its confirm gives the same safety check
    expect(naming(/episodes\.log\(/)).toEqual(['modules/ai-logging/ai-drafts.service.ts', 'modules/migraine/migraine.controller.ts']);
  });

  it.each([
    [SymptomEntriesController, 3],
    [MeasurementsController, 4],
    [CycleRecordsController, 2],
    [BleedingDaysController, 2],
  ])('every create and change route of %o is marked', (controller, count) => {
    const handlers = Object.getOwnPropertyNames(controller.prototype)
      .map((name) => (controller.prototype as unknown as Record<string, object>)[name])
      .filter((handler) => [RequestMethod.POST, RequestMethod.PATCH, RequestMethod.PUT].includes(Reflect.getMetadata('method', handler)));
    expect(handlers).toHaveLength(count);
    for (const handler of handlers) expect(Reflect.getMetadata(SAFETY_KIND, handler)).toBeDefined();
  });
});

describe('what is taken from a write’s answer', () => {
  it('reads each kind, and both halves of a blood pressure', () => {
    const base = { id: 'r1', userId: 'u1' };
    expect(checkedRecords('CYCLE', { ...base, bleedingIntensity: 'HEAVY' })[0]).toMatchObject({ recordKind: 'CYCLE', record: { subject: 'bleeding', intensity: 'HEAVY' } });
    expect(checkedRecords('BLEEDING', { ...base, intensity: 'LIGHT' })[0].record).toEqual({ subject: 'bleeding', intensity: 'LIGHT' });
    expect(checkedRecords('MEASUREMENT', { ...base, type: 'BLOOD_GLUCOSE', value: '5.5', unitCode: 'mmol/L' })[0].record).toEqual({ subject: 'measurement', type: 'BLOOD_GLUCOSE', value: 5.5, unitCode: 'mmol/L' });
    expect(checkedRecords('MEASUREMENT', { ...base, type: 'WEIGHT', value: null })[0].record).toMatchObject({ value: Number.NaN });
    const pair = checkedRecords('BLOOD_PRESSURE', { systolic: { ...base, type: 'BLOOD_PRESSURE_SYSTOLIC', value: '1', unitCode: 'mm[Hg]' }, diastolic: { ...base, id: 'r2', type: 'BLOOD_PRESSURE_DIASTOLIC', value: '1', unitCode: 'mm[Hg]' } });
    expect(pair.map((item) => [item.recordKind, item.recordId])).toEqual([['MEASUREMENT', 'r1'], ['MEASUREMENT', 'r2']]);
    for (const bad of [null, {}, { id: 'r1' }, { userId: 'u1' }]) expect(() => checkedRecords('SYMPTOM', bad)).toThrow();
  });

  it('reads every checked field of a symptom', () => {
    expect(checkedRecords('SYMPTOM', { id: 'r1', userId: 'u1', termCode: 'HEADACHE', severity: 'SEVERE', painScore: 0, painLocations: ['HEAD'] })[0].record).toEqual(
      { subject: 'symptom', termCode: 'HEADACHE', severity: 'SEVERE', painScore: 0, painLocations: ['HEAD'] },
    );
  });

  it('joins several answers: any match, else any doubt', () => {
    const none = { state: 'NO_RULE_MATCHED' as const, level: null, matches: [], notAssessed: [] };
    const doubt = { state: 'NOT_ASSESSED' as const, level: null, matches: [], notAssessed: ['NO_RULE_FOR_THIS' as const] };
    const match = (level: 'SAME_DAY' | 'EMERGENCY_NOW', ruleKey: string) => ({ state: 'MATCHED' as const, level, matches: [{ ruleKey, version: 1, level, guidanceContentKey: 'synthetic' }], notAssessed: [] });
    expect(combine([none, none]).state).toBe('NO_RULE_MATCHED');
    expect(combine([none, doubt])).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(combine([doubt, none]).state).toBe('NOT_ASSESSED');
    expect(combine([doubt, match('SAME_DAY', 'b'), match('EMERGENCY_NOW', 'z')])).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW', notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(combine([match('SAME_DAY', 'b'), match('SAME_DAY', 'b')]).matches).toHaveLength(1);
    expect(combine([]).state).toBe('NOT_ASSESSED');
  });
});
