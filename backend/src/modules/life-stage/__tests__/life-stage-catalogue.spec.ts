import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LifeStage } from '../../../generated/prisma/client.js';
import { JOURNEYS } from '../../onboarding/journey-catalogue.js';
import { MODULES } from '../../onboarding/module-registry.js';
import { LIFE_STAGE_CATALOGUE, LIFE_STAGES, UNSET, isLifeStage } from '../life-stage-catalogue.js';

const SRC = join(import.meta.dirname, '..', '..', '..');
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'generated' || name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? sources(path) : name.endsWith('.ts') ? [path] : [];
  });

describe('life-stage catalogue (M12.1, D1, D5)', () => {
  it('has exactly the eight stages of the database, and UNSET is not one of them', () => {
    expect([...LIFE_STAGES].sort()).toEqual(Object.values(LifeStage).sort());
    expect(LIFE_STAGES).toHaveLength(8);
    expect(isLifeStage(UNSET)).toBe(false);
    expect(Object.hasOwn(LIFE_STAGE_CATALOGUE, UNSET)).toBe(false);
  });

  it('offers only modules and journeys that exist, and describes availability only', () => {
    for (const stage of Object.values(LIFE_STAGE_CATALOGUE)) {
      for (const key of stage.modules) expect(Object.hasOwn(MODULES, key), `${stage.key} module ${key}`).toBe(true);
      for (const key of stage.journeys) expect(Object.hasOwn(JOURNEYS, key), `${stage.key} journey ${key}`).toBe(true);
      // no notification kind belongs to a stage until stage C tags one
      expect(stage.notificationKinds).toEqual([]);
    }
  });

  it('lists, for each stage, only the kinds of supporting record the plan allows', () => {
    const kinds = Object.fromEntries(Object.values(LIFE_STAGE_CATALOGUE).map((stage) => [stage.key, [...stage.supportKinds]]));
    expect(kinds).toEqual({
      TRACKING: [], CONCEIVING: ['TRYING_PERIOD'], PREGNANT: ['PREGNANCY'], PREGNANCY_ENDED: ['PREGNANCY'], POSTPARTUM: ['PREGNANCY'],
      MOTHERHOOD: [], PERIMENOPAUSE: ['PERIODS_STOPPED_STATEMENT'], MENOPAUSE: ['PERIODS_STOPPED_STATEMENT'],
    });
  });
});

describe('who may write or read a life stage (M12.1, AC1, AC7b)', () => {
  const files = sources(SRC);
  const inModule = (path: string) => path.includes('/modules/life-stage/');

  it('is written only by the life-stage service: no job, listener, signup or backfill creates or changes a stage', () => {
    const writes = /lifeStageEntry\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|INSERT\s+INTO\s+"LifeStageEntry"|UPDATE\s+"LifeStageEntry"|DELETE\s+FROM\s+"LifeStageEntry"/;
    const writers = files.filter((path) => writes.test(readFileSync(path, 'utf8')) && !inModule(path)).map((path) => path.slice(SRC.length));
    expect(writers).toEqual([]);
    const inside = files.filter((path) => inModule(path) && /lifeStageEntry\s*\.\s*(create|update)\b/.test(readFileSync(path, 'utf8'))).map((path) => path.slice(SRC.length));
    expect(inside).toEqual(['/modules/life-stage/life-stage.service.ts']);
  });

  it('is read by nothing that decides what a woman may do: no feature requires, prompts for or falls back on a stage', () => {
    const readers = files
      .filter((path) => !inModule(path) && /lifeStageEntry\b|LifeStageService|life-stage\.service/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(SRC.length))
      .sort();
    // (M14.4) the proactive engine's life-stage provider, which only reads the stage she confirmed and when, to offer reading for a stage she chose herself; it never requires, prompts for or falls back on a stage
    // the registry that names this table's writer, the replay check that asks only whether an id exists, and (M13.10 wave 3) the conversational
    // logging service, which write a stage only when she states it in chat and confirms it twice, and (M13.9) FEMME AI's condition-journey
    // contributor, which only reads the stage she confirmed, as the owner and only when her profile kind is in use, and (M14.1, M14.5) her experience context, which only reads the stage she confirmed to order the default home among sections her own modules already give her (it never hides, enables or requires anything): nothing else
    expect(readers).toEqual(['/modules/ai-logging/ai-drafts.service.ts', '/modules/ai-orchestrator/ai-journey-contributors.ts', '/modules/experience/experience-context.service.ts', '/modules/health-records/health-record-registry.ts', '/modules/idempotency/idempotency.service.ts', '/modules/personalisation/personalisation.service.ts', '/modules/proactive/providers/life-stage.provider.ts']);
  });

  it('never treats an unset stage as a particular stage', () => {
    const service = readFileSync(join(SRC, 'modules', 'life-stage', 'life-stage.service.ts'), 'utf8');
    expect(service).not.toMatch(/\?\?\s*['"]TRACKING['"]|\|\|\s*['"]TRACKING['"]|default\w*Stage/i);
  });
});
