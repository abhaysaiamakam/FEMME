import { Injectable } from '@nestjs/common';

import { PreferenceStoreService } from '../experience/preference-store.service.js';
import { decisionReport, USEFULNESS_METRICS, usefulnessReport, type StatRow } from './insights-math.js';
import { ProactiveStore } from './proactive-store.js';

/**
 * What staff may see about the proactive engine: aggregates only, a group under five women withheld, only women with PERSONALISATION consent
 * counted for what they did (M14.4 D35, D36; PRO-066) and the daily snapshot into the M14.3 trend table, so the reminder-usefulness slot of
 * the personalisation evaluation has a history. Never a woman, never a value.
 */
@Injectable()
export class ProactiveInsightsService {
  constructor(
    private readonly store: ProactiveStore,
    private readonly preferences: PreferenceStoreService,
  ) {}

  private async rows(now: Date): Promise<StatRow[]> {
    const raw = await this.store.statRowsForReport();
    const women = await this.preferences.countedWomen([...new Set(raw.map((row) => row.userId))].slice(0, 5000));
    return raw.filter((row) => women.has(row.userId)).map((row) => ({ ...row, paused: !!row.pausedUntil && row.pausedUntil.getTime() > now.getTime() }));
  }

  async usefulness(now = new Date()) {
    return { generatedOn: now.toISOString().slice(0, 10), ...usefulnessReport(await this.rows(now)) };
  }

  async decisions(now = new Date(), days = 30) {
    const bounded = Math.min(Math.max(days, 1), 90);
    const since = new Date(new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`).getTime() - bounded * 86_400_000);
    return { generatedOn: now.toISOString().slice(0, 10), periodDays: bounded, rows: decisionReport(await this.store.decisionCounts(since)), limits: ['Reason codes and counts only. A cell built from fewer than five women is withheld.'] };
  }

  /** One row per scope and metric for today in the M14.3 trend table; a group under the floor stores no value (the database refuses one). */
  async snapshot(now = new Date()): Promise<{ rows: number }> {
    const report = await this.usefulness(now);
    const day = new Date(`${report.generatedOn}T00:00:00.000Z`);
    let rows = 0;
    for (const scope of report.scopes) {
      for (const metric of USEFULNESS_METRICS) {
        const c = scope.metrics[metric];
        await this.store.saveMetricDay(day, scope.scope, metric, c.women, c.value);
        rows += 1;
      }
    }
    return { rows };
  }
}
