import { Injectable } from '@nestjs/common';

import { MedicationsService } from '../../medications/medications.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, daysBetween, statesFromList, tryBuild } from './util.js';

interface MedRow { id: string; revision?: number; status?: string; updatedAt?: unknown }

/**
 * Her medicine list has not been looked at for a long time (M14.4 D17): asks whether it is up to date, never advises, and uses no name, dose
 * or schedule. The most recently touched active medicine decides how long it has been; if she touches any, the item is withdrawn.
 */
@Injectable()
export class MedicationsProvider implements ProactiveProvider {
  readonly id = 'medications';
  readonly domain = 'MEDICATIONS' as const;
  readonly kinds = ['MEDICATION_LIST_CHECK'] as const;

  constructor(private readonly medications: MedicationsService) {}

  private async active(userId: string): Promise<MedRow[]> {
    return ((await this.medications.listMyMedications(userId)) as unknown as MedRow[]).filter((row) => row.status === 'ACTIVE');
  }

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const rows = await this.active(ctx.userId);
    const touched = rows.map((row) => dayOf(row.updatedAt)).filter((day): day is Date => day !== null).sort((a, b) => b.getTime() - a.getTime())[0];
    if (!touched) return [];
    const days = daysBetween(touched, ctx.now);
    if (days < ctx.cfg.thresholds.medicationListCheckDays) return [];
    const newest = [...rows].sort((a, b) => (dayOf(b.updatedAt)?.getTime() ?? 0) - (dayOf(a.updatedAt)?.getTime() ?? 0))[0] as MedRow;
    const candidate = tryBuild({
      kind: 'MEDICATION_LIST_CHECK', subjectKey: 'medication-list', supportClass: 'OPEN_RECORD', support: [{ type: 'MEDICATION', id: newest.id, revision: newest.revision }],
      validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 21 * 86_400_000), whyCode: 'LIST_NOT_CONFIRMED', params: { days: Math.min(days, 999) },
      signals: { strength: 60, novelty: 50, actionability: 75, ageDays: Math.min(days, 90) }, inputKey: `${newest.id}:${newest.revision ?? 0}:${Math.floor(days / 30)}`,
    });
    return candidate ? [candidate] : [];
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    if (!support.some((ref) => ref.type === 'MEDICATION')) return new Map();
    const rows = await this.active(userId);
    const newest = rows.map((row) => dayOf(row.updatedAt)?.getTime() ?? 0).sort((a, b) => b - a)[0] ?? 0;
    // any medicine touched since the item was made changes what it says: its revision no longer matches
    return statesFromList(support, 'MEDICATION', new Map(rows.map((row) => [row.id, { revision: row.revision, open: (dayOf(row.updatedAt)?.getTime() ?? 0) === newest }])), true);
  }
}
