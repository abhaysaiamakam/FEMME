import { Injectable } from '@nestjs/common';

import { BehaviourService, type SignalChange } from '../../behaviour/behaviour.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { TopicCode } from '../copy/templates.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { tryBuild } from './util.js';

const TOPIC: Readonly<Partial<Record<string, TopicCode>>> = { SCREEN_MINUTES: 'SCREEN_TIME', NIGHT_MINUTES: 'NIGHT_USE', PICKUPS: 'PICKUPS', ACTIVE_MINUTES: 'ACTIVITY', STEPS: 'STEPS' };

/** The one change worth asking about: furthest from her usual, as a share of it. Charging, battery and FEMME use are never asked about (BEH-034). */
export function largestChange(changes: readonly SignalChange[]): (SignalChange & { state: 'HIGHER' | 'LOWER' }) | null {
  const moved = changes.filter((item): item is SignalChange & { state: 'HIGHER' | 'LOWER' } => item.asks && TOPIC[item.signal] !== undefined && (item.state === 'HIGHER' || item.state === 'LOWER'));
  const share = (item: (typeof moved)[number]) => Math.abs(item.recent - item.usual) / Math.max(1, item.usual);
  return moved.sort((a, b) => share(b) - share(a) || a.signal.localeCompare(b.signal))[0] ?? null;
}

/** A question about a change in her own routine (M17.2, BEH-031, BEH-033). A question, never a conclusion about her health. */
@Injectable()
export class RoutineProvider implements ProactiveProvider {
  readonly id = 'routine';
  readonly domain = 'BEHAVIOUR' as const;
  readonly kinds = ['ROUTINE_CHANGE'] as const;

  constructor(private readonly behaviour: BehaviourService) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    if (!ctx.kinds.has('ROUTINE_CHANGE')) return [];
    const change = largestChange((await this.behaviour.changes(ctx.userId, ctx.now)).changes);
    if (!change) return [];
    const candidate = tryBuild({
      kind: 'ROUTINE_CHANGE', subjectKey: `routine:${change.signal}`, supportClass: 'CONFIRMED_RECORD', support: [{ type: 'BEHAVIOUR_SIGNAL', id: change.signal }],
      validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 7 * 86_400_000), whyCode: 'ROUTINE_DIFFERS', params: { days: 7, topic: TOPIC[change.signal]! },
      signals: { strength: 50, novelty: 70, actionability: 50, ageDays: 0 }, inputKey: `${change.state}:${change.from.slice(0, 7)}`,
    });
    return candidate ? [candidate] : [];
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    const refs = support.filter((ref) => ref.type === 'BEHAVIOUR_SIGNAL');
    if (!refs.length) return out;
    const moved = new Set((await this.behaviour.changes(userId)).changes.filter((item) => item.state === 'HIGHER' || item.state === 'LOWER').map((item) => item.signal as string));
    for (const ref of refs) out.set(`BEHAVIOUR_SIGNAL:${ref.id}`, { status: moved.has(ref.id) ? 'CURRENT' : 'EDITED' });
    return out;
  }
}
