import { Injectable } from '@nestjs/common';

import { CycleRecordsService } from '../../cycle-records/cycle-records.service.js';
import { SymptomEntriesService } from '../../symptom-entries/symptom-entries.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, daysBetween, isoDate, statesFromList, tryBuild, viewDay } from './util.js';

interface SymptomRow { id: string; revision?: number; startedOn?: unknown; endedOn?: unknown }
interface CycleRow { id: string; revision?: number; periodStart?: unknown; periodEnd?: unknown }

/**
 * Open records (M14.4 D17; PRO-040): a symptom she noted and never ended, and a period with a start and no end. It reads only through the
 * services that already check her permission, and uses only that a record exists, is still open, and how long. Never its name, its
 * severity or her words. The item is withdrawn the moment she ends the record (its revision changes or it closes).
 */
@Injectable()
export class RecordsProvider implements ProactiveProvider {
  readonly id = 'records';
  readonly domain = 'RECORDS' as const;
  readonly kinds = ['FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD'] as const;

  constructor(
    private readonly symptoms: SymptomEntriesService,
    private readonly cycles: CycleRecordsService,
  ) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const out: Candidate[] = [];
    if (ctx.kinds.has('FOLLOW_UP_EPISODE')) {
      for (const row of (await this.symptoms.listMySymptoms(ctx.userId)) as unknown as SymptomRow[]) {
        const started = viewDay(row.startedOn);
        if (!started || row.endedOn) continue;
        const open = daysBetween(started, ctx.now);
        if (open < ctx.cfg.thresholds.episodeOpenDays || open > 60) continue;
        const candidate = tryBuild({
          kind: 'FOLLOW_UP_EPISODE', subjectKey: `symptom:${row.id}`, supportClass: 'OPEN_RECORD', support: [{ type: 'SYMPTOM', id: row.id, revision: row.revision }],
          validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 7 * 86_400_000), whyCode: 'OPEN_EPISODE', params: { days: open, topic: 'SYMPTOMS' },
          signals: { strength: 60, novelty: 70, actionability: 80, ageDays: open }, inputKey: `${row.id}:${row.revision ?? 0}:${Math.floor(open / 7)}`,
        });
        if (candidate) out.push(candidate);
      }
    }
    if (ctx.kinds.has('INCOMPLETE_RECORD')) {
      for (const row of (await this.cycles.listMyCycleRecords(ctx.userId)) as unknown as CycleRow[]) {
        const start = dayOf(row.periodStart);
        if (!start || row.periodEnd) continue;
        const open = daysBetween(start, ctx.now);
        if (open < ctx.cfg.thresholds.cycleOpenDays || open > 120) continue;
        const candidate = tryBuild({
          kind: 'INCOMPLETE_RECORD', subjectKey: `cycle:${row.id}`, supportClass: 'OPEN_RECORD', support: [{ type: 'CYCLE_RECORD', id: row.id, revision: row.revision }],
          validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 14 * 86_400_000), whyCode: 'OPEN_CYCLE', params: { date: isoDate(start), topic: 'PERIOD' },
          signals: { strength: 65, novelty: 60, actionability: 85, ageDays: open }, inputKey: `${row.id}:${row.revision ?? 0}`,
        });
        if (candidate) out.push(candidate);
      }
    }
    return out;
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    if (support.some((ref) => ref.type === 'SYMPTOM')) {
      const rows = (await this.symptoms.listMySymptoms(userId)) as unknown as SymptomRow[];
      for (const [key, state] of statesFromList(support, 'SYMPTOM', new Map(rows.map((row) => [row.id, { revision: row.revision, open: !row.endedOn }])), true)) out.set(key, state);
    }
    if (support.some((ref) => ref.type === 'CYCLE_RECORD')) {
      const rows = (await this.cycles.listMyCycleRecords(userId)) as unknown as CycleRow[];
      for (const [key, state] of statesFromList(support, 'CYCLE_RECORD', new Map(rows.map((row) => [row.id, { revision: row.revision, open: !row.periodEnd }])), true)) out.set(key, state);
    }
    return out;
  }
}
