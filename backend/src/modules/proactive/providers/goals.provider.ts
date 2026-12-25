import { Injectable } from '@nestjs/common';

import { GoalProgressService } from '../../lifestyle-summary/goal-progress.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { statesFromList, tryBuild } from './util.js';

const MOST_GOALS = 3;

/**
 * An update on a goal she set (H4 stage C, M14.4 D17): says how many records she added about it in the last 30 days, and nothing else. Never that she is
 * doing well or badly, never a target. A goal with no counted records (her own, or the sensitive one) makes no item, and one with none added makes none.
 * It reads through the goal-progress service only. If she changes or archives the goal, the item is withdrawn.
 */
@Injectable()
export class GoalsProvider implements ProactiveProvider {
  readonly id = 'goals';
  readonly domain = 'GOALS' as const;
  readonly kinds = ['GOAL_PROGRESS'] as const;

  constructor(private readonly goals: GoalProgressService) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const progress = await this.goals.progress(ctx.userId, ctx.now);
    const out: Candidate[] = [];
    for (const goal of progress.goals) {
      const n = goal.records?.recordedInPeriod ?? 0;
      if (n < 1) continue;
      const candidate = tryBuild({
        kind: 'GOAL_PROGRESS', subjectKey: `goal:${goal.goalId}`, supportClass: 'CONFIRMED_RECORD', support: [{ type: 'GOAL', id: goal.goalId, revision: goal.revision }],
        validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 14 * 86_400_000), whyCode: 'GOAL_RECORDS', params: { date: goal.setOn, n },
        signals: { strength: 40, novelty: 50, actionability: 35, ageDays: 0 }, inputKey: `${goal.goalId}:${goal.revision}:${n}`,
      });
      if (candidate) out.push(candidate);
      if (out.length >= MOST_GOALS) break;
    }
    return out;
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    if (!support.some((ref) => ref.type === 'GOAL')) return new Map();
    const current = await this.goals.goalStates(userId, support.filter((ref) => ref.type === 'GOAL').map((ref) => ref.id));
    return statesFromList(support, 'GOAL', current, true);
  }
}
