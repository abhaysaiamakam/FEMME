import { Injectable } from '@nestjs/common';

import { CyclePredictionsService } from '../../cycle-predictions/cycle-predictions.service.js';
import { CycleRecordsService } from '../../cycle-records/cycle-records.service.js';
import type { Candidate, EstimateBand, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, isoDate, tryBuild } from './util.js';

interface PredictionRow { id: string; type?: string; predictedDate?: unknown; confidence?: unknown; current?: boolean | null; permissionWithdrawn?: true }
interface CycleRow { periodEnd?: unknown }
const AHEAD_DAYS = 3;

const bandOf = (confidence: unknown): EstimateBand => {
  const value = typeof confidence === 'number' ? confidence : typeof confidence === 'string' ? Number(confidence) : Number.NaN;
  return value >= 0.7 ? 'HIGH' : value >= 0.4 ? 'MEDIUM' : 'LOW';
};

/**
 * An estimate for her next period or fertile window (M14.4 D17; PRO-040): only when she asked for estimates, only a **current** estimate, only
 * in the days just before, and always labelled as an estimate with how sure it is. It is never said as a fact and never as "late".
 */
@Injectable()
export class PredictionsProvider implements ProactiveProvider {
  readonly id = 'predictions';
  readonly domain = 'CYCLE_PREDICTIONS' as const;
  readonly kinds = ['UPCOMING_EXPECTED'] as const;

  constructor(
    private readonly predictions: CyclePredictionsService,
    private readonly cycles: CycleRecordsService,
  ) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const out: Candidate[] = [];
    const today = new Date(`${isoDate(ctx.now)}T00:00:00.000Z`).getTime();
    const complete = ((await this.cycles.listMyCycleRecords(ctx.userId)) as unknown as CycleRow[]).filter((row) => row.periodEnd).length;
    if (complete < 2) return out;
    for (const row of (await this.predictions.listMyPredictions(ctx.userId)) as unknown as PredictionRow[]) {
      if (row.current === false || row.permissionWithdrawn) continue;
      const topic = row.type === 'NEXT_PERIOD' ? 'PERIOD' : row.type === 'FERTILE_WINDOW_START' ? 'FERTILE_WINDOW' : null;
      const day = dayOf(row.predictedDate);
      if (!topic || !day) continue;
      const ahead = Math.floor((day.getTime() - today) / 86_400_000);
      if (ahead < 0 || ahead > AHEAD_DAYS) continue;
      const candidate = tryBuild({
        kind: 'UPCOMING_EXPECTED', subjectKey: `prediction:${row.type}`, supportClass: 'PREDICTION_ESTIMATE', support: [{ type: 'PREDICTION', id: row.id }],
        validFrom: ctx.now, validUntil: new Date(day.getTime() + 86_400_000), whyCode: 'ESTIMATES_ON', params: { n: Math.min(complete, 99), date: isoDate(day), topic },
        sensitivity: topic === 'FERTILE_WINDOW' ? ['FERTILITY'] : [], estimate: bandOf(row.confidence),
        signals: { strength: bandOf(row.confidence) === 'HIGH' ? 80 : bandOf(row.confidence) === 'MEDIUM' ? 60 : 40, novelty: 70, actionability: 55, ageDays: 0 }, inputKey: `${row.id}`,
      });
      if (candidate) out.push(candidate);
    }
    return out;
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    if (!support.some((ref) => ref.type === 'PREDICTION')) return out;
    const rows = (await this.predictions.listMyPredictions(userId)) as unknown as PredictionRow[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const ref of support) {
      if (ref.type !== 'PREDICTION') continue;
      const row = byId.get(ref.id);
      const key = `PREDICTION:${ref.id}`;
      out.set(key, !row ? { status: 'DELETED' } : row.current === false || row.permissionWithdrawn ? { status: 'EDITED' } : { status: 'CURRENT' });
    }
    return out;
  }
}
