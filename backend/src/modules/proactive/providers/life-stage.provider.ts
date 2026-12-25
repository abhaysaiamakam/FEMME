import { Injectable } from '@nestjs/common';

import { LifeStageService } from '../../life-stage/life-stage.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { SensitivityTag } from '../proactive-kinds.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, daysBetween, isoDate, tryBuild } from './util.js';

/** What a stage touches, for the context guard. A stage that ended a pregnancy is treated as the pregnancy family. */
const TAGS: Readonly<Record<string, SensitivityTag[]>> = { CONCEIVING: ['FERTILITY'], PREGNANT: ['PREGNANCY'], PREGNANCY_ENDED: ['PREGNANCY'], POSTPARTUM: ['POSTPARTUM'], MOTHERHOOD: ['BABY'] };
const RECENT_DAYS = 14;

/**
 * Education at a milestone she confirmed herself (M14.4 D17; PRO-040): only that she confirmed a new stage lately, never why or what happened.
 * Withdrawn if she moves to another stage or removes the entry.
 */
@Injectable()
export class LifeStageProvider implements ProactiveProvider {
  readonly id = 'life-stage';
  readonly domain = 'LIFE_STAGE' as const;
  readonly kinds = ['MILESTONE_EDUCATION'] as const;

  constructor(private readonly stages: LifeStageService) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const view = await this.stages.get(ctx.userId);
    const current = view.current as { stage: string; entryId: string | null; effectiveOn: string | null; confirmedAt: Date | null };
    if (current.stage === 'UNSET' || !current.entryId || !current.confirmedAt) return [];
    const confirmed = dayOf(current.confirmedAt);
    if (!confirmed) return [];
    const age = daysBetween(confirmed, ctx.now);
    if (age > RECENT_DAYS) return [];
    const candidate = tryBuild({
      kind: 'MILESTONE_EDUCATION', subjectKey: `stage:${current.stage}`, supportClass: 'CONFIRMED_RECORD', support: [{ type: 'STAGE', id: current.entryId }],
      validFrom: ctx.now, validUntil: new Date(confirmed.getTime() + 28 * 86_400_000), whyCode: 'STAGE_CONFIRMED', params: { date: isoDate(confirmed) },
      sensitivity: TAGS[current.stage] ?? [], signals: { strength: 85, novelty: 90, actionability: 60, ageDays: age }, inputKey: current.entryId,
    });
    return candidate ? [candidate] : [];
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    if (!support.some((ref) => ref.type === 'STAGE')) return out;
    const view = await this.stages.get(userId);
    const ids = new Set((view.history as Array<{ id: string }>).map((entry) => entry.id));
    for (const ref of support) {
      if (ref.type !== 'STAGE') continue;
      const key = `STAGE:${ref.id}`;
      if (!ids.has(ref.id)) out.set(key, { status: 'DELETED' });
      else out.set(key, { status: (view.current as { entryId: string | null }).entryId === ref.id ? 'CURRENT' : 'EDITED' });
    }
    return out;
  }
}
