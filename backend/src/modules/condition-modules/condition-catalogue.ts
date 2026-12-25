import { Inject, Injectable, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { ADENOMYOSIS_DEFINITION, ENDOMETRIOSIS_DEFINITION } from '../pain/pain-definitions.js';
import { PMDD_DEFINITION } from '../pmdd/pmdd-definition.js';
import { MENOPAUSE_DEFINITION } from '../menopause/menopause-definition.js';
import { THYROID_DEFINITION } from '../thyroid/thyroid-definition.js';
import { PCOS_DEFINITION } from '../pcos/pcos-definition.js';
import { MIGRAINE_DEFINITION } from '../migraine/migraine-definition.js';
import { JOURNEYS, type JourneyDefinition } from '../onboarding/journey-catalogue.js';
import { MODULE_LIST, type ModuleDefinition, type ModuleKey } from '../onboarding/module-registry.js';
import { type ConditionDefinition, definitionProblems } from './condition-definitions.js';

export const CONDITION_DEFINITIONS = Symbol('CONDITION_DEFINITIONS');
export const CONDITION_MODULES_SETTING = 'FEMME_CONDITION_MODULES';

/** The conditions that exist (M10.3 onward). Each opens only through the release gate below. */
export const SHIPPED_CONDITION_DEFINITIONS: readonly ConditionDefinition[] = [MIGRAINE_DEFINITION, PCOS_DEFINITION, THYROID_DEFINITION, ENDOMETRIOSIS_DEFINITION, ADENOMYOSIS_DEFINITION, MENOPAUSE_DEFINITION, PMDD_DEFINITION];

/** Modules that are not a condition but open through the same release gate, each with the journey that enables it (M7.5). */
export const GATED_JOURNEY_MODULES: readonly string[] = ['fertility'];

/** Preview is for testers on synthetic data. It refuses to start anywhere but development and test (as ADR-033). */
export function previewEnabled(setting: string | undefined, nodeEnv: string | undefined): boolean {
  if (setting !== 'preview') return false;
  if (nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new Error(`${CONDITION_MODULES_SETTING}=preview is allowed only when NODE_ENV is development or test.`);
  }
  return true;
}

export type ModuleRelease = 'OFF' | 'PREVIEW' | 'APPROVED';

/** The release gate (plan §4.3): an approved pack releases a module; preview opens an unreviewed one to testers. */
export function moduleRelease(hasDefinition: boolean, packApproved: boolean, preview: boolean): ModuleRelease {
  if (!hasDefinition) return 'OFF';
  if (packApproved) return 'APPROVED';
  return preview ? 'PREVIEW' : 'OFF';
}

@Injectable()
export class ConditionCatalogue {
  private readonly preview: boolean;

  constructor(
    @Inject(CONDITION_DEFINITIONS) private readonly definitions: readonly ConditionDefinition[],
    config: ConfigService,
  ) {
    this.preview = previewEnabled(config.get<string>(CONDITION_MODULES_SETTING), config.get<string>('NODE_ENV'));
    const problems = definitionProblems(definitions);
    if (problems.length) throw new Error(`Invalid condition module definitions: ${problems.join('; ')}`);
  }

  release(key: string): ModuleRelease {
    // No pack can be approved until the signed store exists (M3.5).
    return moduleRelease(GATED_JOURNEY_MODULES.includes(key) || this.definitions.some((definition) => definition.key === key), false, this.preview);
  }

  /** The definition of a module that may be used now, or null. */
  open(key: string): ConditionDefinition | null {
    return this.release(key) === 'OFF' ? null : (this.definitions.find((definition) => definition.key === key) ?? null);
  }

  /** The open module that asks to be offered for this condition code (or, with `everyModule`, any open one), or null. */
  offeredFor(conditionCode: string, everyModule = false): ConditionDefinition | null {
    return this.definitions.find((definition) => (everyModule || definition.offerOnCondition) && definition.conditionCodes.includes(conditionCode) && this.release(definition.key) !== 'OFF') ?? null;
  }

  /** The journey catalogue as it stands here: a gated journey is available, and enables its module, once that is open. */
  journeys(): Record<string, JourneyDefinition> {
    return Object.fromEntries(
      Object.entries(JOURNEYS as Record<string, JourneyDefinition>).map(([key, journey]) => [
        key,
        GATED_JOURNEY_MODULES.includes(key) && this.release(key) !== 'OFF' ? { ...journey, availability: 'AVAILABLE' as const, enables: [key as ModuleKey], plannedModules: [] } : journey,
      ]),
    );
  }

  /** Released by an approved pack, and released only while a help resource is verified (M10.8, H10). */
  needsHelpResource(key: string): boolean {
    return this.release(key) === 'APPROVED' && this.definitions.some((definition) => definition.key === key && definition.requiresHelpResource);
  }

  /**
   * The module registry as it stands here: a released or previewed condition module is available. A released module that
   * needs a help resource is not, while none is verified.
   */
  modules(helpVerified = false): ModuleDefinition[] {
    return MODULE_LIST.map((module) =>
      this.release(module.key) === 'OFF' || (!helpVerified && this.needsHelpResource(module.key)) ? module : { ...module, availability: 'AVAILABLE' as const },
    );
  }
}

@Module({
  imports: [ConfigModule],
  providers: [{ provide: CONDITION_DEFINITIONS, useValue: SHIPPED_CONDITION_DEFINITIONS }, ConditionCatalogue],
  exports: [ConditionCatalogue],
})
export class ConditionCatalogueModule {}
