import { JOURNEYS } from './journey-catalogue.js';
import { MODULE_LIST, type ModuleDefinition } from './module-registry.js';

export type ModuleOrigin = 'DEFAULT' | 'JOURNEY' | 'HER_CHOICE';

/** Her stored explicit choice for one module. */
export interface ModuleChoice {
  moduleKey: string;
  state: 'ENABLED' | 'DISABLED';
}

/** One of her active (not withdrawn) journeys. */
export interface ActiveJourney {
  journeyKey: string;
  state: 'INTERESTED' | 'ENABLED';
}

export interface ResolvedModule {
  definition: ModuleDefinition;
  enabled: boolean;
  origin: ModuleOrigin;
}

/**
 * Module state (M1.6, plan §4; ADR-056). Derived on every read, never copied:
 *
 *  1. her stored explicit choice, if any, always wins (origin HER_CHOICE);
 *  2. otherwise ENABLED when at least one of her ENABLED journeys enables the
 *     module (origin JOURNEY); INTERESTED journeys enable nothing;
 *  3. otherwise the cold-start default (origin DEFAULT).
 *
 * A PLANNED module is never enabled, whatever a stale row says. Because only
 * her explicit choices are persisted, withdrawing a journey needs no write:
 * the module falls back to rule 2 for the journeys that remain, or to rule 3.
 *
 * Pure: the catalogue and registry are parameters so the rules can be
 * checked with any journey/module combination (a module shared by several
 * journeys, for instance).
 */
export function resolveModuleStates(
  choices: readonly ModuleChoice[],
  journeys: readonly ActiveJourney[],
  catalogue: Record<string, { enables: readonly string[] }> = JOURNEYS,
  modules: readonly ModuleDefinition[] = MODULE_LIST,
): ResolvedModule[] {
  const enabledByJourney = new Set<string>(
    journeys
      .filter((journey) => journey.state === 'ENABLED' && Object.hasOwn(catalogue, journey.journeyKey))
      .flatMap((journey) => [...catalogue[journey.journeyKey].enables]),
  );
  return modules.map((definition) => {
    const available = definition.availability === 'AVAILABLE';
    const choice = choices.find((row) => row.moduleKey === definition.key);
    if (choice) return { definition, enabled: available && choice.state === 'ENABLED', origin: 'HER_CHOICE' };
    if (enabledByJourney.has(definition.key)) return { definition, enabled: available, origin: 'JOURNEY' };
    return { definition, enabled: available && definition.defaultEnabled, origin: 'DEFAULT' };
  });
}
