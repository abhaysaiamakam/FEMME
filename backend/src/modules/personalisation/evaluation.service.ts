import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { cell, FLOOR, METRICS, metricsOf, recommend, type Cell, type FeedbackRow, type MetricName, type OutcomeRow } from './evaluation-math.js';
import { STABILITY } from './stability.js';

const PURPOSE = CONSENT_PURPOSES.PERSONALISATION;
const MAX_WOMEN = 5000;

export interface EvaluationReport {
  generatedOn: string;
  periodDays: number;
  floor: number;
  /** Aggregates only: no woman, no preference value. */
  scopes: Array<{ scope: string; metrics: Record<MetricName, Cell> }>;
  ai: { helpfulPct: Cell };
  reminderUsefulness: { status: 'AVAILABLE'; at: 'GET /staff/proactive/usefulness'; trend: 'the PROACTIVE_* metrics under the PROACTIVE:* scopes of the trend route' };
  recommendations: ReturnType<typeof recommend>;
  limits: string[];
}

/**
 * The evaluation of personalisation across women (M14.3 D3 to D6). **Aggregates only**: no woman-level row leaves this service, a figure
 * for fewer than the floor of women is withheld, and only women with her PERSONALISATION consent and collection not paused are counted at all.
 */
@Injectable()
export class EvaluationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
  ) {}

  /** The women among these whose consent is active and whose collection is not paused: the one rule for being counted. */
  private async counted(userIds: readonly string[]): Promise<Set<string>> {
    const paused = new Set((await this.prisma.personalisationControl.findMany({ where: { userId: { in: [...userIds] }, collectionPaused: true }, select: { userId: true } })).map((row) => row.userId));
    const keep = new Set<string>();
    for (const userId of userIds) {
      if (paused.has(userId)) continue;
      if ((await this.consent.checkConsent(userId, PURPOSE.consentType, PURPOSE.key)).authorized) keep.add(userId);
    }
    return keep;
  }

  private async load(now: Date, days: number): Promise<{ outcomes: OutcomeRow[]; feedback: FeedbackRow[] }> {
    const since = new Date(new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`).getTime() - days * 86_400_000);
    const rows = await this.prisma.adaptationOutcome.findMany({ where: { appliedOn: { gte: since } }, select: { userId: true, changeId: true, key: true, how: true, appliedOn: true, shareBeforePct: true, shareAfterPct: true, revertedOn: true }, take: MAX_WOMEN * 20 });
    const women = await this.counted([...new Set(rows.map((row) => row.userId))].slice(0, MAX_WOMEN));
    const outcomes = rows.filter((row) => women.has(row.userId));
    const feedbackRows = await this.prisma.adaptationFeedback.findMany({ where: { changeId: { in: outcomes.map((row) => row.changeId) } }, select: { userId: true, changeId: true, key: true, verdict: true } });
    return { outcomes, feedback: feedbackRows.filter((row) => women.has(row.userId)) };
  }

  /** What FEMME AI's answers earned, from the thumbs women already gave (counted women only; the same floor). */
  private async aiHelpful(now: Date, days: number): Promise<Cell> {
    const since = new Date(now.getTime() - days * 86_400_000);
    const rows = await this.prisma.aiMessageFeedback.findMany({ where: { createdAt: { gte: since }, rating: { in: ['HELPFUL', 'NOT_HELPFUL'] } }, select: { userId: true, rating: true }, take: MAX_WOMEN * 20 });
    const helpful = rows.filter((row) => row.rating === 'HELPFUL').length;
    return cell(new Set(rows.map((row) => row.userId)).size, rows.length === 0 ? null : Math.round((helpful / rows.length) * 100));
  }

  async report(now = new Date(), days = 90): Promise<EvaluationReport> {
    const { outcomes, feedback } = await this.load(now, days);
    const keys = [...new Set(outcomes.map((row) => row.key))].sort();
    const scopes = ['ALL', ...keys].map((scope) => {
      const rows = scope === 'ALL' ? outcomes : outcomes.filter((row) => row.key === scope);
      const answers = scope === 'ALL' ? feedback : feedback.filter((row) => row.key === scope);
      return { scope, metrics: metricsOf(rows, answers, now) };
    });
    return {
      generatedOn: now.toISOString().slice(0, 10),
      periodDays: days,
      floor: FLOOR,
      scopes,
      ai: { helpfulPct: await this.aiHelpful(now, days) },
      reminderUsefulness: { status: 'AVAILABLE', at: 'GET /staff/proactive/usefulness', trend: 'the PROACTIVE_* metrics under the PROACTIVE:* scopes of the trend route' },
      recommendations: recommend(outcomes, feedback, { margin: STABILITY.margin, minDays: STABILITY.minDays, quietDays: STABILITY.quietDays }),
      limits: [
        'These figures show whether adaptation was kept, undone or called helpful. They cannot show that anyone\'s health or wellbeing improved.',
        `Any group under ${FLOOR} women is withheld. Several reports over time can still reveal a small change, so staff access stays limited.`,
        'The limits behind the recommendations are draft defaults. Nothing was changed by this report.',
      ],
    };
  }

  /** One row per scope and metric for today; a group under the floor stores no value (the database refuses one). */
  async snapshot(now = new Date()): Promise<{ rows: number }> {
    const report = await this.report(now);
    const day = new Date(`${report.generatedOn}T00:00:00.000Z`);
    let rows = 0;
    for (const scope of report.scopes) {
      for (const metric of METRICS) {
        const c = scope.metrics[metric];
        await this.prisma.personalisationMetricDay.upsert({
          where: { day_scope_metric: { day, scope: scope.scope, metric } },
          create: { day, scope: scope.scope, metric, women: c.women, value: c.value },
          update: { women: c.women, value: c.value },
        });
        rows += 1;
      }
    }
    return { rows };
  }

  /** The stored daily aggregates for one metric, oldest first. */
  async trend(metric: string, scope = 'ALL', days = 90) {
    const since = new Date(Date.now() - Math.min(Math.max(days, 1), 400) * 86_400_000);
    const rows = await this.prisma.personalisationMetricDay.findMany({ where: { metric, scope, day: { gte: since } }, orderBy: { day: 'asc' } });
    return rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), women: row.women, value: row.value, reason: row.value === null ? (row.women >= FLOOR ? 'NO_DATA' : 'TOO_FEW') : null }));
  }
}
