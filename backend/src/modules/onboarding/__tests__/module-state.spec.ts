import { describe, expect, it } from 'vitest';

import type { ModuleDefinition } from '../module-registry.js';
import { type ActiveJourney, type ModuleChoice, resolveModuleStates } from '../module-state.js';

/**
 * M1.6 (ADR-056): module state is derived from her explicit choices, her
 * active journeys and the cold-start defaults, and nothing else is stored.
 * A synthetic catalogue lets the tests use a module that two journeys share,
 * which the real v1 catalogue does not contain.
 */
const module = (key: string, extra: Partial<ModuleDefinition> = {}): ModuleDefinition => ({
  key,
  title: key,
  availability: 'AVAILABLE',
  recordTables: [],
  scopes: [],
  consentPurposes: [],
  defaultEnabled: false,
  ...extra,
});
const MODULES = [module('base', { defaultEnabled: true }), module('shared'), module('solo'), module('later', { availability: 'PLANNED', plannedMilestone: 'M99.9' })];
const CATALOGUE = {
  a: { enables: ['shared', 'solo'] },
  b: { enables: ['shared'] },
  c: { enables: ['later'] },
};
const state = (choices: ModuleChoice[], journeys: ActiveJourney[]) =>
  Object.fromEntries(resolveModuleStates(choices, journeys, CATALOGUE, MODULES).map((m) => [m.definition.key, `${m.enabled ? 'on' : 'off'}:${m.origin}`]));
const on = (journeyKey: string): ActiveJourney => ({ journeyKey, state: 'ENABLED' });

describe('derived module state (ADR-056)', () => {
  it('with no choice and no journey, every module follows its cold-start default', () => {
    expect(state([], [])).toEqual({ base: 'on:DEFAULT', shared: 'off:DEFAULT', solo: 'off:DEFAULT', later: 'off:DEFAULT' });
  });

  it('an ENABLED journey enables its modules; an INTERESTED one enables nothing', () => {
    expect(state([], [on('a')])).toMatchObject({ shared: 'on:JOURNEY', solo: 'on:JOURNEY', base: 'on:DEFAULT' });
    expect(state([], [{ journeyKey: 'a', state: 'INTERESTED' }])).toMatchObject({ shared: 'off:DEFAULT', solo: 'off:DEFAULT' });
  });

  it('her explicit choice always wins over a journey, in both directions', () => {
    expect(state([{ moduleKey: 'shared', state: 'DISABLED' }], [on('a'), on('b')])).toMatchObject({ shared: 'off:HER_CHOICE', solo: 'on:JOURNEY' });
    expect(state([{ moduleKey: 'solo', state: 'ENABLED' }], [])).toMatchObject({ solo: 'on:HER_CHOICE' });
    expect(state([{ moduleKey: 'base', state: 'DISABLED' }], [])).toMatchObject({ base: 'off:HER_CHOICE' });
  });

  it('withdrawing a journey never overrides her explicit choice', () => {
    const choices: ModuleChoice[] = [{ moduleKey: 'shared', state: 'DISABLED' }, { moduleKey: 'solo', state: 'ENABLED' }];
    const withJourney = state(choices, [on('a')]);
    const withdrawn = state(choices, []);
    expect(withJourney).toMatchObject({ shared: 'off:HER_CHOICE', solo: 'on:HER_CHOICE' });
    expect(withdrawn).toMatchObject({ shared: 'off:HER_CHOICE', solo: 'on:HER_CHOICE' });
  });

  it('a module shared by two enabled journeys stays enabled until both are withdrawn', () => {
    expect(state([], [on('a'), on('b')])).toMatchObject({ shared: 'on:JOURNEY' });
    expect(state([], [on('b')])).toMatchObject({ shared: 'on:JOURNEY', solo: 'off:DEFAULT' });
    expect(state([], [on('a')])).toMatchObject({ shared: 'on:JOURNEY', solo: 'on:JOURNEY' });
    expect(state([], [])).toMatchObject({ shared: 'off:DEFAULT' });
  });

  it('every ENABLED journey counts, not only the first: a module only the second one enables is on', () => {
    expect(state([], [on('b'), on('a')])).toMatchObject({ shared: 'on:JOURNEY', solo: 'on:JOURNEY' });
    expect(state([], [{ journeyKey: 'b', state: 'INTERESTED' }, on('a')])).toMatchObject({ shared: 'on:JOURNEY', solo: 'on:JOURNEY' });
  });

  it('defaults are restored when no explicit choice and no enabling journey remain', () => {
    const before = state([], [on('a'), on('b')]);
    const after = state([], []);
    expect(before).toMatchObject({ shared: 'on:JOURNEY', solo: 'on:JOURNEY' });
    expect(after).toEqual(state([], []));
    expect(after).toEqual({ base: 'on:DEFAULT', shared: 'off:DEFAULT', solo: 'off:DEFAULT', later: 'off:DEFAULT' });
  });

  it('a planned module is never enabled, even from a stale choice or an ENABLED journey', () => {
    expect(state([{ moduleKey: 'later', state: 'ENABLED' }], [on('c')])).toMatchObject({ later: 'off:HER_CHOICE' });
    expect(state([], [on('c')])).toMatchObject({ later: 'off:JOURNEY' });
  });

  it('the result depends only on its inputs: the same inputs give the same state, in any order', () => {
    const choices: ModuleChoice[] = [{ moduleKey: 'solo', state: 'DISABLED' }, { moduleKey: 'base', state: 'ENABLED' }];
    expect(state(choices, [on('a'), on('b')])).toEqual(state([...choices].reverse(), [on('b'), on('a')]));
  });

  it('an unknown journey key enables nothing', () => {
    expect(state([], [on('removed-journey')])).toEqual(state([], []));
  });
});
