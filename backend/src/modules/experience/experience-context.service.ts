import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { PreferencesService } from '../health-profile/preferences.service.js';
import { LifeStageService } from '../life-stage/life-stage.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { resolveExperience, type ResolverInput } from './experience-resolver.js';

/** One accepted or chosen preference, as stored: never a count, never a suggestion that is still waiting. */
export interface ChosenPreference {
  key: string;
  value: string | string[];
  origin: 'EXPLICIT' | 'INFERRED';
  source: string;
  evidenceDays: number | null;
  evidenceShare: number | null;
}

/**
 * What FEMME knows about **how she wants her experience**, in one place (M14.5 D1, D15, D16; PAH-040, PAH-050). Her language, how she likes
 * to interact, how much detail, the modules and journeys she switched on, the life stage she confirmed, and the preferences she chose or
 * accepted. The home, FEMME AI, voice, education and later reminders and reports all read **this**, so they cannot disagree.
 *
 * It holds **no health record, no use count, no suggestion she has not accepted and nothing inferred from how she uses the app beyond a
 * preference she accepted or switched on herself**. Reading it does not widen what anyone may read of her health: that stays with the
 * health-category consent. `version` changes whenever any input changes, so a surface can show which version it used.
 */
export interface ExperienceContext {
  version: string;
  language: string;
  /** Her time zone, so that a day is the day where she is. */
  timeZone: string;
  interactionMode: string | null;
  explanationDetail: string | null;
  modules: string[];
  journeys: string[];
  stage: string;
  chosen: Record<string, string | string[]>;
  entries: ChosenPreference[];
  /** The selections as the module service reports them, for her own screens. */
  selection: Awaited<ReturnType<ModuleSelectionService['experience']>>;
}

@Injectable()
export class ExperienceContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly preferences: PreferencesService,
    private readonly modules: ModuleSelectionService,
    private readonly lifeStage: LifeStageService,
  ) {}

  async read(userId: string): Promise<ExperienceContext> {
    const [rows, selection, stage, settings] = await Promise.all([
      this.prisma.preferenceEntry.findMany({ where: { userId, status: 'ACTIVE' }, orderBy: { key: 'asc' } }),
      this.modules.experience(userId),
      this.lifeStage.current(userId),
      this.preferences.getMine(userId),
    ]);
    const entries: ChosenPreference[] = rows.map((row) => ({ key: row.key, value: row.value as string | string[], origin: row.origin, source: row.source, evidenceDays: row.evidenceDays, evidenceShare: row.evidenceShare }));
    const chosen = Object.fromEntries(entries.map((entry) => [entry.key, entry.value]));
    const modules = selection.modules.map((module) => module.key);
    const journeys = selection.journeys.map((journey) => journey.key);
    const base = { language: settings.language, timeZone: settings.timeZone, interactionMode: settings.interactionMode, explanationDetail: settings.explanationDetail, modules, journeys, stage: String(stage.stage), chosen };
    return { version: versionOf(base), ...base, entries, selection };
  }

  /** Her effective experience: the pure resolver over the one context, so the home and every other surface agree. */
  resolve(context: ExperienceContext, provenance?: ResolverInput['provenance']) {
    return resolveExperience({ enabledModules: context.modules, stage: context.stage, saved: context.chosen, journeyCount: context.journeys.length, provenance });
  }
}

/** A stable fingerprint of the inputs: the same inputs always give the same version, and any change gives another. */
export function versionOf(input: { language: string; timeZone?: string; interactionMode: string | null; explanationDetail: string | null; modules: readonly string[]; journeys: readonly string[]; stage: string; chosen: Record<string, string | string[]> }): string {
  const canonical = JSON.stringify({
    l: input.language,
    i: input.interactionMode,
    d: input.explanationDetail,
    m: [...input.modules].sort(),
    j: [...input.journeys].sort(),
    s: input.stage,
    c: Object.keys(input.chosen).sort().map((key) => [key, input.chosen[key]]),
  });
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}
