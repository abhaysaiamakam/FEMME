import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PERMISSION_SCOPES } from '../../access-control/constants/permission-scopes.js';
import { isConsentPurposeKey } from '../../consent/consent-purposes.js';
import { TABLE_REGISTRY } from '../../health-records/health-record-registry.js';
import { JOURNEY_CATALOGUE_VERSION, JOURNEY_LIST, STEP_LIST } from '../journey-catalogue.js';
import { MODULES, MODULE_LIST, MODULE_REGISTRY_VERSION, isModuleKey } from '../module-registry.js';

/** M1.6 plan §3, §8: the onboarding registries agree with the rest of the system. */
describe('onboarding registries (M1.6)', () => {
  it('every module names existing scopes, health-record tables and consent purposes', () => {
    for (const module of MODULE_LIST) {
      for (const scope of module.scopes) expect(Object.keys(PERMISSION_SCOPES), `${module.key} ${scope}`).toContain(scope);
      for (const table of module.recordTables) expect(TABLE_REGISTRY[table]?.role, `${module.key} ${table}`).toBe('HEALTH_RECORD');
      for (const purpose of module.consentPurposes) expect(isConsentPurposeKey(purpose), `${module.key} ${purpose}`).toBe(true);
    }
  });

  it('planned modules are empty and name their milestone; available ones name records', () => {
    for (const module of MODULE_LIST) {
      if (module.availability === 'PLANNED') {
        expect(module.plannedMilestone, module.key).toMatch(/^M\d+\.\d+$/);
        expect([...module.recordTables, ...module.scopes, ...module.consentPurposes], module.key).toEqual([]);
        expect(module.defaultEnabled, module.key).toBe(false);
      } else {
        expect(module.recordTables.length, module.key).toBeGreaterThan(0);
      }
    }
  });

  it('cold-start defaults are records, profile and documents only: no condition, no cycle (D3)', () => {
    expect(MODULE_LIST.filter((module) => module.defaultEnabled).map((module) => module.key)).toEqual(['profile', 'health-records', 'documents']);
    expect(MODULES['cycle-tracking'].defaultEnabled).toBe(false);
  });

  it('journeys name existing modules; available journeys enable only available modules', () => {
    for (const journey of JOURNEY_LIST) {
      for (const key of [...journey.enables, ...journey.plannedModules]) expect(isModuleKey(key), `${journey.key} ${key}`).toBe(true);
      for (const key of journey.enables) expect(MODULES[key].availability, `${journey.key} enables ${key}`).toBe('AVAILABLE');
      for (const key of journey.plannedModules) expect(MODULES[key].availability, `${journey.key} plans ${key}`).toBe('PLANNED');
    }
  });

  it('planned journeys enable nothing and offer no intake step (D1)', () => {
    const planned = JOURNEY_LIST.filter((journey) => journey.availability === 'PLANNED');
    expect(planned.map((journey) => journey.key).sort()).toEqual(['fertility', 'menopause', 'migraine', 'pcos']);
    for (const journey of planned) {
      expect(journey.enables, journey.key).toEqual([]);
      expect(journey.steps, journey.key).toEqual([]);
      expect(journey.plannedModules.length, journey.key).toBeGreaterThan(0);
    }
  });

  it('intake steps are keyed by their journey, unique, and derive progress from health-record tables', () => {
    const keys = STEP_LIST.map((step) => step.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const journey of JOURNEY_LIST) for (const step of journey.steps) expect(step.key.startsWith(`${journey.key}.`), step.key).toBe(true);
    for (const step of STEP_LIST) expect(TABLE_REGISTRY[step.doneWhenRecordsIn]?.role, step.key).toBe('HEALTH_RECORD');
  });

  it('the condition step asks for an explicit status through the validated onboarding route (D7, D12)', () => {
    const step = STEP_LIST.find((candidate) => candidate.key === 'records-only.condition');
    expect(step).toMatchObject({ route: 'POST /onboarding/me/steps/condition' });
    expect(step?.fields).toContain('status');
  });

  it('every intake step names a route of the published OpenAPI document', () => {
    const document = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../../docs/api/openapi.json'), 'utf8')) as {
      paths: Record<string, Record<string, unknown>>;
    };
    for (const step of STEP_LIST) {
      const [method, path] = step.route.split(' ');
      expect(document.paths[path]?.[method.toLowerCase()], step.route).toBeDefined();
    }
  });

  it('catalogue v1 and registry v2 are pinned: a change needs a new version', () => {
    const digest = createHash('sha256').update(JSON.stringify({ JOURNEY_LIST, MODULE_LIST })).digest('hex');
    expect({ JOURNEY_CATALOGUE_VERSION, MODULE_REGISTRY_VERSION }).toEqual({ JOURNEY_CATALOGUE_VERSION: 'v1', MODULE_REGISTRY_VERSION: 'v2' });
    expect(digest).toBe(V1_DIGEST);
  });
});

// SHA-256 of catalogue v1 (M1.6, 2026-12-05) with registry v2: four condition modules added as PLANNED (M10.2).
const V1_DIGEST = '371ba011bf470bca21dd11f9ce66cb32ca0a935796e4dbf1002d404f8cb66ba2';
