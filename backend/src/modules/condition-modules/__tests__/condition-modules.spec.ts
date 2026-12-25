import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { TimelineEventType } from '../../health-timeline/timeline.types.js';
import { MODULES } from '../../onboarding/module-registry.js';
import { ConditionCatalogue, SHIPPED_CONDITION_DEFINITIONS, moduleRelease, previewEnabled } from '../condition-catalogue.js';
import { type ConditionDefinition, MODULE_SECTIONS, definitionProblems, sectionsOf } from '../condition-definitions.js';
import { parseConditionPack } from '../condition-pack.js';
import { SECTION_TYPES } from '../condition-records.service.js';

/** SYNTHETIC test data: not a real module and not clinically meaningful. */
const synthetic = (over: Partial<ConditionDefinition> = {}): ConditionDefinition => ({
  key: 'migraine',
  version: 1,
  conditionCodes: ['MIGRAINE'],
  symptomCodes: ['HEADACHE'],
  measurementTypes: ['BLOOD_PRESSURE_SYSTOLIC'],
  labTestCodes: [],
  checkInKinds: ['STRESS'],
  kinds: ['sleep'],
  reportSections: ['symptoms', 'sleep'],
  contentSlots: ['synthetic-education'],
  packKey: 'synthetic-pack',
  ...over,
});

const catalogue = (definitions: ConditionDefinition[], env: Record<string, string>) =>
  new ConditionCatalogue(definitions, { get: (key: string) => env[key] } as never);

describe('condition module definitions (M10.2)', () => {
  it('registers all seven condition modules of the specification', () => {
    for (const key of ['pcos', 'endometriosis', 'migraine', 'thyroid', 'pmdd', 'adenomyosis', 'menopause']) {
      expect(MODULES, key).toHaveProperty(key);
    }
  });

  it('ships seven conditions, and all are valid definitions', () => {
    expect(SHIPPED_CONDITION_DEFINITIONS.map((definition) => definition.key)).toEqual(['migraine', 'pcos', 'thyroid', 'endometriosis', 'adenomyosis', 'menopause', 'pmdd']);
    expect(definitionProblems(SHIPPED_CONDITION_DEFINITIONS)).toEqual([]);
  });

  it('accepts a definition whose every name exists, and refuses one that names anything else', () => {
    expect(definitionProblems([synthetic()])).toEqual([]);
    for (const [over, expected] of [
      [{ key: 'unknown-module' as never }, 'not a registered module'],
      [{ version: 0 }, 'version'],
      [{ conditionCodes: [] }, 'names no condition code'],
      [{ conditionCodes: ['NOPE'] }, 'unknown condition code'],
      [{ symptomCodes: ['NOPE'] }, 'unknown symptom code'],
      [{ labTestCodes: ['NOPE'] }, 'unknown laboratory test code'],
      [{ measurementTypes: ['NOPE' as never] }, 'unknown measurement type'],
      [{ checkInKinds: ['NOPE' as never] }, 'unknown check-in kind'],
      [{ kinds: ['journal' as never] }, 'unknown record kind'],
      [{ reportSections: ['food' as const] }, 'reports a section it does not show'],
      [{ packKey: 'Not A Key' }, 'not a valid key'],
      [{ contentSlots: ['../x'] }, 'not a valid key'],
    ] as Array<[Partial<ConditionDefinition>, string]>) {
      expect(definitionProblems([synthetic(over)]).join(' | '), expected).toContain(expected);
    }
    expect(definitionProblems([synthetic(), synthetic()]).join()).toContain('defined twice');
    expect(() => catalogue([synthetic({ symptomCodes: ['NOPE'] })], {})).toThrow(/unknown symptom code/);
  });

  it('shows what she linked, and listed kinds only when named; the journal is in no section', () => {
    expect(sectionsOf(synthetic({ measurementTypes: [], checkInKinds: [], kinds: [] }))).toEqual(['conditions', 'symptoms', 'medications', 'laboratory', 'events']);
    expect(sectionsOf(synthetic())).toEqual(['conditions', 'symptoms', 'medications', 'laboratory', 'measurements', 'events', 'sleep', 'check-ins']);
    const types = MODULE_SECTIONS.flatMap((section) => [...SECTION_TYPES[section]]);
    expect(types).not.toContain(TimelineEventType.JOURNAL);
    expect(types).not.toContain(TimelineEventType.CYCLE_PREDICTION);
    expect(new Set(types).size).toBe(types.length);
  });
});

describe('release gate (M10.2)', () => {
  it('opens only with an approved pack, or in preview', () => {
    expect(moduleRelease(false, true, true)).toBe('OFF');
    expect(moduleRelease(true, false, false)).toBe('OFF');
    expect(moduleRelease(true, false, true)).toBe('PREVIEW');
    expect(moduleRelease(true, true, false)).toBe('APPROVED');
    expect(moduleRelease(true, true, true)).toBe('APPROVED');
  });

  it('allows preview only in development and test, and only for the exact word', () => {
    expect(previewEnabled('preview', 'test')).toBe(true);
    expect(previewEnabled('preview', 'development')).toBe(true);
    for (const environment of ['production', 'staging', '', undefined]) expect(() => previewEnabled('preview', environment), String(environment)).toThrow(/development or test/);
    for (const setting of [undefined, '', 'enabled', 'PREVIEW', 'true']) expect(previewEnabled(setting, 'production'), String(setting)).toBe(false);
  });

  it('makes a module available only while it is open', () => {
    const availability = (env: Record<string, string>) => catalogue([synthetic()], env).modules().find((module) => module.key === 'migraine')!.availability;
    expect(availability({ NODE_ENV: 'test' })).toBe('PLANNED');
    expect(availability({ NODE_ENV: 'test', FEMME_CONDITION_MODULES: 'preview' })).toBe('AVAILABLE');
    const open = catalogue([synthetic()], { NODE_ENV: 'test', FEMME_CONDITION_MODULES: 'preview' });
    expect(open.open('migraine')?.packKey).toBe('synthetic-pack');
    expect(open.open('pcos')).toBeNull();
    expect(catalogue([synthetic()], { NODE_ENV: 'test' }).open('migraine')).toBeNull();
  });
});

describe('condition-pack/1 (M10.2)', () => {
  const statement = { text: 'Synthetic statement', source: { title: 'Synthetic source', publisher: 'Synthetic publisher', url: 'https://example.test/a', accessedOn: '2026-12-13' } };
  const pack = () => ({
    format: 'condition-pack/1', moduleKey: 'migraine', version: 1, status: 'DRAFT', signOff: null,
    scope: [statement], terminology: [], trackingCategories: [], education: [], calculations: [], safetyRules: ['synthetic-rule'],
  });

  it('reads a draft with sourced statements', () => {
    expect(parseConditionPack(pack())).toMatchObject({ ok: true });
  });

  it('reads the migraine draft as a draft', () => {
    const file = join(import.meta.dirname, '../../../../../docs/clinical-governance/M10.3-migraine-pack.draft.json');
    expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: 'migraine', status: 'DRAFT', signOff: null } });
  });

  it('refuses anything signed, approved, unsourced or unknown', () => {
    for (const [over, expected] of [
      [{ status: 'APPROVED' }, 'only a DRAFT'],
      [{ signOff: { by: 'someone' } }, 'signOff must be null'],
      [{ signOff: undefined }, 'signOff must be null'],
      [{ format: 'condition-pack/2' }, 'unknown format'],
      [{ extra: true }, 'unknown field extra'],
      [{ moduleKey: 'Bad Key' }, 'moduleKey'],
      [{ version: 1.5 }, 'version'],
      [{ safetyRules: [{ level: 'x' }] }, 'safetyRules'],
      [{ education: 'text' }, 'education must be a list'],
      [{ scope: [{ text: 'no source' }] }, 'needs text and source'],
      [{ scope: [{ ...statement, approved: true }] }, 'needs text and source'],
      [{ scope: [{ ...statement, text: ' ' }] }, 'needs text and source'],
      [{ scope: [{ text: 'x', source: { title: 'only' } }] }, 'title and a publisher'],
      [{ scope: [{ text: 'x', source: { ...statement.source, url: 'http://example.test' } }] }, 'must be https'],
      [{ scope: [{ text: 'x', source: { ...statement.source, accessedOn: 'today' } }] }, 'YYYY-MM-DD'],
      [{ scope: [{ text: 'x', source: { ...statement.source, note: 'n' } }] }, 'unknown field note'],
    ] as Array<[Record<string, unknown>, string]>) {
      const result = parseConditionPack({ ...pack(), ...over });
      expect(result.ok ? '' : result.problems.join(' | '), JSON.stringify(over)).toContain(expected);
    }
    for (const value of [null, 'pack', []]) expect(parseConditionPack(value)).toEqual({ ok: false, problems: ['not an object'] });
  });
});
