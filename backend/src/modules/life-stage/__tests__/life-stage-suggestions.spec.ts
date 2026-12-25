import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATA_RIGHTS_REGISTRY } from '../../data-rights/data-rights.registry.js';
import { LIFE_STAGE_CATALOGUE, LIFE_STAGES, type CurrentStage } from '../life-stage-catalogue.js';
import { SUGGESTION_CODES, suggestStages, type StageFacts } from '../life-stage-suggestions.js';

const none: StageFacts = { ongoingPregnancyId: null, endedPregnancyId: null, openTryingPeriodId: null, periodsStoppedStatementId: null };
const codes = (current: CurrentStage, facts: Partial<StageFacts>, hidden: string[] = []) => suggestStages(current, { ...none, ...facts }, new Set(hidden)).map((item) => item.code);

describe('stage suggestions (M12.1 stage B, D4, D8, AC10)', () => {
  it('suggests nothing without records', () => {
    for (const stage of ['UNSET', ...LIFE_STAGES] as const) expect(codes(stage, {})).toEqual([]);
  });

  it('points at an ongoing pregnancy record, an open trying period, an ended pregnancy record and a statement, and at nothing else', () => {
    expect(codes('UNSET', { ongoingPregnancyId: 'p' })).toEqual(['ONGOING_PREGNANCY_RECORD']);
    expect(codes('TRACKING', { openTryingPeriodId: 't' })).toEqual(['OPEN_TRYING_PERIOD']);
    expect(codes('PREGNANT', { endedPregnancyId: 'e' })).toEqual(['PREGNANCY_RECORD_ENDED']);
    expect(codes('MOTHERHOOD', { periodsStoppedStatementId: 's' })).toEqual(['PERIODS_STOPPED_STATEMENT']);
  });

  it('stays quiet when her confirmed stage already says it', () => {
    expect(codes('PREGNANT', { ongoingPregnancyId: 'p' })).toEqual([]);
    expect(codes('CONCEIVING', { openTryingPeriodId: 't' })).toEqual([]);
    expect(codes('MENOPAUSE', { periodsStoppedStatementId: 's' })).toEqual([]);
    expect(codes('PERIMENOPAUSE', { periodsStoppedStatementId: 's' })).toEqual([]);
    // an ended pregnancy record is pointed out only to someone whose stage is still pregnant, and never while another is ongoing
    expect(codes('UNSET', { endedPregnancyId: 'e' })).toEqual([]);
    expect(codes('PREGNANT', { endedPregnancyId: 'e', ongoingPregnancyId: 'p' })).toEqual([]);
  });

  it('hides a suggestion only for the call it is hidden in', () => {
    const facts = { ongoingPregnancyId: 'p', openTryingPeriodId: 't' };
    expect(codes('UNSET', facts, ['OPEN_TRYING_PERIOD'])).toEqual(['ONGOING_PREGNANCY_RECORD']);
    expect(codes('UNSET', facts)).toEqual(['ONGOING_PREGNANCY_RECORD', 'OPEN_TRYING_PERIOD']);
  });

  it('offers choices and picks none; every candidate accepts the kind of record it is based on', () => {
    const all = suggestStages('UNSET', { ongoingPregnancyId: 'p', endedPregnancyId: null, openTryingPeriodId: 't', periodsStoppedStatementId: 's' });
    const ended = suggestStages('PREGNANT', { ...none, endedPregnancyId: 'e' });
    for (const suggestion of [...all, ...ended]) {
      for (const stage of suggestion.candidateStages) expect(LIFE_STAGE_CATALOGUE[stage].supportKinds, `${suggestion.code} ${stage}`).toContain(suggestion.basedOn.kind);
      expect(suggestion.note).toContain('Nothing changes unless you do');
    }
    expect(ended[0].candidateStages).toEqual(['PREGNANCY_ENDED', 'POSTPARTUM']);
    expect(all.find((item) => item.code === 'PERIODS_STOPPED_STATEMENT')!.candidateStages).toEqual(['PERIMENOPAUSE', 'MENOPAUSE']);
    expect(new Set(SUGGESTION_CODES).size).toBe(4);
  });
});

describe('where a suggestion may go (M12.1, AC10)', () => {
  const SRC = join(import.meta.dirname, '..', '..', '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (['generated', '__tests__', 'node_modules'].includes(name)) return [];
      return statSync(path).isDirectory() ? walk(path) : name.endsWith('.ts') ? [path] : [];
    });

  it('is computed by pure code that writes, sends and reads nothing', () => {
    // the code itself: not its imports of types, nor its comments
    const source = readFileSync(join(SRC, 'modules', 'life-stage', 'life-stage-suggestions.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(import|\/\/).*$/gm, '');
    expect(source).not.toMatch(/prisma|PrismaService|\.create\(|\.update\(|\.delete|notification|queue|process\.env|new Date|Date\.now/i);
  });

  it('is used by nothing but her own request for her stage: no job, listener, notification or check-in reads it', () => {
    const users = walk(SRC).filter((path) => /suggestStages|life-stage-suggestions/.test(readFileSync(path, 'utf8')) && !path.includes('/modules/life-stage/')).map((path) => path.slice(SRC.length));
    expect(users).toEqual([]);
    const service = readFileSync(join(SRC, 'modules', 'life-stage', 'life-stage.service.ts'), 'utf8');
    expect((service.match(/suggestStages\(/g) ?? []).length).toBe(1);
  });
});

describe('what happens to her stages in her export, deletion and retention (M12.1 stage B)', () => {
  it('are exported, deleted with her account and kept like her other health records', () => {
    expect(DATA_RIGHTS_REGISTRY.LifeStageEntry).toMatchObject({ sensitivity: 'HEALTH', export: 'INCLUDED', erasure: 'CASCADE', retention: 'MEDICAL_RECORDS', people: { userId: 'HER' } });
  });
});
