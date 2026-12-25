import { Injectable } from '@nestjs/common';

import { ExperienceContextService } from '../../experience/experience-context.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { DAY_MS, tryBuild } from './util.js';

export const SUMMARY_KEY = 'summary.everyDays';
export const SUMMARY_CHOICES = ['30', '60', '90'] as const;

const dayNumber = (now: Date): number => Math.floor(now.getTime() / DAY_MS);

/**
 * Her chosen regular summary (H4 stage C, M14.4 D17): when she has said "a summary every 30, 60 or 90 days", one item says it is time. Support is her own
 * choice (class USER_REQUEST) and nothing about her health. Each period of her chosen length gives one item, whatever she records. If she changes or
 * turns off the choice, the item is withdrawn. The draft report is made only when she asks for it from the item, and nothing is approved or shared.
 */
@Injectable()
export class SummaryScheduleProvider implements ProactiveProvider {
  readonly id = 'summary-schedule';
  readonly domain = 'RECORDS' as const;
  readonly kinds = ['PERIODIC_SUMMARY'] as const;

  constructor(private readonly experience: ExperienceContextService) {}

  private async chosen(userId: string): Promise<number | null> {
    const value = (await this.experience.read(userId)).chosen[SUMMARY_KEY];
    return typeof value === 'string' && (SUMMARY_CHOICES as readonly string[]).includes(value) ? Number(value) : null;
  }

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const days = await this.chosen(ctx.userId);
    if (days === null) return [];
    const period = Math.floor(dayNumber(ctx.now) / days);
    const candidate = tryBuild({
      kind: 'PERIODIC_SUMMARY', subjectKey: `summary:${days}`, supportClass: 'USER_REQUEST', support: [{ type: 'SCHEDULE', id: `every-${days}` }],
      validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 7 * DAY_MS), whyCode: 'SUMMARY_SCHEDULE', params: { days },
      signals: { strength: 45, novelty: 40, actionability: 70, ageDays: 0 }, inputKey: `${days}:${period}`,
    });
    return candidate ? [candidate] : [];
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    const refs = support.filter((ref) => ref.type === 'SCHEDULE' && ref.id.startsWith('every-'));
    if (refs.length === 0) return out;
    const days = await this.chosen(userId);
    for (const ref of refs) out.set(`SCHEDULE:${ref.id}`, days !== null && ref.id === `every-${days}` ? { status: 'CURRENT' } : { status: 'EDITED' });
    return out;
  }
}
