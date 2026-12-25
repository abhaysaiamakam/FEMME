import { Injectable } from '@nestjs/common';

import { CrossConditionDataLayer } from '../../cross-condition/cross-condition-data-layer.service.js';
import { computeFeatures, type FeatureSet } from '../../cross-condition/relationship/features.js';
import { RelationshipCatalog } from '../../cross-condition/relationship/relationship-catalog.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { TopicCode } from '../copy/templates.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { isoDate, sensitivityOf, tryBuild } from './util.js';

/** The things she can choose to record. A symptom is never one: FEMME does not ask a woman for more headaches. */
export const ASKABLE: Readonly<Record<string, TopicCode>> = { sleep: 'SLEEP', hydration: 'WATER', activity: 'ACTIVITY', 'wellbeing-check-ins': 'MOOD', cycles: 'CYCLE' };

/**
 * The one thing that would let a comparison run, or null. Only when **every** shortfall is something she can record: if it is also short of the
 * symptom itself, nothing is said.
 */
export function missingPiece(shortfall: FeatureSet['shortfall'], domainOf: (input: string) => string): TopicCode | null {
  if (shortfall.length === 0) return null;
  const topics = shortfall.map((item) => ASKABLE[item.of === 'cycles' ? 'cycles' : domainOf(item.input!)]);
  return topics.every((topic) => topic !== undefined) ? topics[0] : null;
}

/**
 * "A little more and FEMME can check this" (owner decision, 2026-12-23). Reads through the cross-condition data layer, which applies her consent
 * and access, and counts only: nothing is analysed or stored. At most one item, the comparison closest to having what it needs.
 */
@Injectable()
export class ReadinessProvider implements ProactiveProvider {
  readonly id = 'readiness';
  readonly domain = 'FINDINGS' as const;
  readonly kinds = ['MORE_NEEDED'] as const;

  constructor(
    private readonly layer: CrossConditionDataLayer,
    private readonly catalog: RelationshipCatalog,
  ) {}

  private async waiting(userId: string, now: Date): Promise<Array<{ key: string; topic: TopicCode; short: number; healthDomains: string[] }>> {
    const today = isoDate(now);
    const window = { from: '1900-01-01', to: today };
    const built = await this.layer.build(userId, window, today);
    if (built.status !== 'OK') return [];
    const out: Array<{ key: string; topic: TopicCode; short: number; healthDomains: string[] }> = [];
    for (const item of await this.catalog.eligible(built.dataset.quality.domains, today)) {
      if (item.status !== 'RUNNABLE') continue;
      const { shortfall } = computeFeatures(item.spec, built.dataset, window, today);
      const topic = missingPiece(shortfall, (name) => item.spec.inputs.find((input) => input.name === name)?.domain ?? '');
      if (topic) out.push({ key: item.relationship.key, topic, short: shortfall.length, healthDomains: item.healthDomains });
    }
    return out.sort((a, b) => a.short - b.short || a.key.localeCompare(b.key));
  }

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    if (!ctx.kinds.has('MORE_NEEDED')) return [];
    const [first] = await this.waiting(ctx.userId, ctx.now);
    if (!first) return [];
    const candidate = tryBuild({
      kind: 'MORE_NEEDED', subjectKey: `readiness:${first.key}`, supportClass: 'OPEN_RECORD', support: [{ type: 'READINESS', id: first.key }],
      validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 7 * 86_400_000), whyCode: 'MORE_RECORDS_NEEDED', params: { topic: first.topic },
      sensitivity: sensitivityOf(`${first.key} ${first.healthDomains.join(' ')}`), signals: { strength: 60, novelty: 60, actionability: 80, ageDays: 0 }, inputKey: first.topic,
    });
    return candidate ? [candidate] : [];
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    const refs = support.filter((ref) => ref.type === 'READINESS');
    if (!refs.length) return out;
    const waiting = new Set((await this.waiting(userId, new Date())).map((item) => item.key));
    for (const ref of refs) out.set(`READINESS:${ref.id}`, { status: waiting.has(ref.id) ? 'CURRENT' : 'EDITED' });
    return out;
  }
}
