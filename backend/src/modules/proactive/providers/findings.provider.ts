import { Injectable } from '@nestjs/common';

import { CyclePredictionsService } from '../../cycle-predictions/cycle-predictions.service.js';
import { FindingsReadService, type FindingView } from '../../findings/findings-read.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, daysBetween, isoDate, sensitivityOf, topicOf, tryBuild } from './util.js';

const FRESH_DAYS = 21;
/** How long before the window of days she usually records it, the heads-up is raised. */
const HEADS_UP_LEAD_DAYS = 3;

interface NextPeriod { id: string; type?: string; predictedDate?: unknown; confidence?: unknown; current?: boolean | null; permissionWithdrawn?: true }

/** A stated recurrence before a period in a finding's result, or null. */
export function beforePeriod(result: unknown): { of: string; daysBefore: number; cycles: number } | null {
  for (const item of (result as { analyses?: unknown[] } | null)?.analyses ?? []) {
    const { analysis, status, result: found } = item as { analysis?: { type?: string; of?: string; window?: { daysBefore?: number } }; status?: string; result?: { stated?: boolean; withEvent?: number } };
    if (analysis?.type !== 'recurrence' || status !== 'DONE' || found?.stated !== true || !analysis.of || !analysis.window?.daysBefore) continue;
    return { of: analysis.of, daysBefore: analysis.window.daysBefore, cycles: found.withEvent ?? 0 };
  }
  return null;
}
const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)));

/**
 * Notices from her findings (M14.4 D3, D17, D21; PRO-042, PRO-054): a current relationship or pattern finding **with a result**, made lately.
 * A first one is "enough to look at together" (a relationship) or "a pattern worth discussing"; a later one that differs from the finding it
 * replaced is "your records look different". Reads only through the findings reader. Everything about quality comes from the finding itself.
 */
@Injectable()
export class FindingsProvider implements ProactiveProvider {
  readonly id = 'findings';
  readonly domain = 'FINDINGS' as const;
  readonly kinds = ['NOTICE_CHANGE', 'REVIEW_PATTERN', 'ANALYSIS_READY', 'PATTERN_HEADS_UP'] as const;

  constructor(
    private readonly findings: FindingsReadService,
    private readonly predictions: CyclePredictionsService,
  ) {}

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const current = await this.findings.list(ctx.userId, { status: 'CURRENT', take: 50 });
    const out: Candidate[] = [];
    for (const finding of current) {
      if (finding.outcome !== 'RESULT' || !finding.current) continue;
      if (finding.findingType !== 'relationship' && finding.findingType !== 'discovery') continue;
      const computed = new Date(finding.computedAt);
      const age = daysBetween(computed, ctx.now);
      if (age > FRESH_DAYS) continue;
      const earlier = (await this.findings.history(ctx.userId, finding.id)).filter((item) => item.id !== finding.id && item.outcome === 'RESULT')[0];
      const changed = earlier !== undefined && earlier.inputHash !== finding.inputHash;
      const kind = earlier ? (changed ? 'NOTICE_CHANGE' : null) : finding.findingType === 'discovery' ? 'REVIEW_PATTERN' : 'ANALYSIS_READY';
      if (!kind || !ctx.kinds.has(kind)) continue;
      const records = new Set(finding.inputs.filter((input) => !input.wholeTable && input.recordId).map((input) => `${input.recordTable}:${input.recordId}`)).size;
      const quality = clamp(85 - 10 * finding.missingInformation.length - 5 * finding.limitations.length);
      const candidate = tryBuild({
        kind,
        subjectKey: `${finding.findingType}:${finding.subjectKey || finding.analysisKey}`,
        supportClass: 'FINDING_RESULT',
        support: [{ type: 'FINDING', id: finding.id }],
        validFrom: ctx.now,
        validUntil: new Date(Math.max(computed.getTime() + FRESH_DAYS * 86_400_000, ctx.now.getTime() + 3 * 86_400_000)),
        // a tag is never dropped to make an item look ordinary: a kind that cannot carry it means no item
        sensitivity: sensitivityOf(`${finding.subjectKey} ${finding.analysisKey}`),
        whyCode: kind === 'NOTICE_CHANGE' ? 'FINDING_CHANGED' : kind === 'REVIEW_PATTERN' ? 'FINDING_PATTERN' : 'FINDING_AVAILABLE',
        params: { n: Math.min(records, 99_999), days: kind === 'NOTICE_CHANGE' && earlier ? Math.min(365, Math.max(1, daysBetween(new Date(earlier.computedAt), computed))) : Math.max(1, Math.min(365, age || 1)), topic: topicOf(`${finding.subjectKey} ${finding.analysisKey}`) },
        signals: { strength: quality, novelty: earlier ? 80 : 90, actionability: 70, ageDays: age },
        inputKey: finding.inputHash.slice(0, 16),
      });
      if (candidate) out.push(candidate);
    }
    if (ctx.kinds.has('PATTERN_HEADS_UP')) out.push(...(await this.headsUp(ctx, current)));
    return out;
  }

  /**
   * "Your headaches have often come before a period, estimated around…" (owner decision, 2026-12-23): only a current finding whose own
   * recurrence gate passed, only with a current next-period estimate, only just before those days. Said as an estimate, never that it will.
   */
  private async headsUp(ctx: ProviderContext, findings: FindingView[]): Promise<Candidate[]> {
    const patterns = findings.flatMap((finding) => {
      const pattern = finding.outcome === 'RESULT' && finding.current && finding.findingType === 'relationship' ? beforePeriod(finding.result) : null;
      return pattern ? [{ finding, pattern }] : [];
    });
    if (!patterns.length) return [];
    const next = ((await this.predictions.listMyPredictions(ctx.userId)) as unknown as NextPeriod[])
      .find((row) => row.type === 'NEXT_PERIOD' && row.current !== false && !row.permissionWithdrawn);
    const day = next ? dayOf(next.predictedDate) : null;
    if (!next || !day) return [];
    const ahead = Math.floor((day.getTime() - Date.parse(`${isoDate(ctx.now)}T00:00:00.000Z`)) / 86_400_000);
    const confidence = Number(next.confidence);
    return patterns.flatMap(({ finding, pattern }) => {
      if (ahead < 0 || ahead > pattern.daysBefore + HEADS_UP_LEAD_DAYS) return [];
      const topic = /headache/.test(pattern.of) ? 'HEADACHE' : topicOf(pattern.of);
      const candidate = tryBuild({
        kind: 'PATTERN_HEADS_UP', subjectKey: `headsup:${finding.subjectKey}`, supportClass: 'PREDICTION_ESTIMATE',
        support: [{ type: 'FINDING', id: finding.id }, { type: 'PREDICTION', id: next.id }],
        validFrom: ctx.now, validUntil: new Date(day.getTime() + 86_400_000), whyCode: 'PATTERN_BEFORE_PERIOD',
        params: { n: Math.min(pattern.cycles, 99), date: isoDate(day), topic }, sensitivity: sensitivityOf(`${finding.subjectKey} ${pattern.of}`),
        estimate: confidence >= 0.7 ? 'HIGH' : confidence >= 0.4 ? 'MEDIUM' : 'LOW',
        signals: { strength: 75, novelty: 80, actionability: 75, ageDays: 0 }, inputKey: next.id,
      });
      return candidate ? [candidate] : [];
    });
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    if (support.some((ref) => ref.type === 'PREDICTION')) {
      const rows = new Map(((await this.predictions.listMyPredictions(userId)) as unknown as NextPeriod[]).map((row) => [row.id, row]));
      for (const ref of support) {
        if (ref.type !== 'PREDICTION') continue;
        const row = rows.get(ref.id);
        out.set(`PREDICTION:${ref.id}`, !row ? { status: 'DELETED' } : row.current === false || row.permissionWithdrawn ? { status: 'EDITED' } : { status: 'CURRENT' });
      }
    }
    for (const ref of support) {
      if (ref.type !== 'FINDING') continue;
      const key = `${ref.type}:${ref.id}`;
      try {
        const view: FindingView = await this.findings.get(userId, ref.id);
        out.set(key, { status: view.status === 'CURRENT' ? 'CURRENT' : view.status === 'STALE' ? 'STALE' : 'SUPERSEDED', outcome: view.outcome === 'RESULT' ? 'RESULT' : 'INSUFFICIENT_DATA' });
      } catch {
        out.set(key, { status: 'DELETED' });
      }
    }
    return out;
  }
}
