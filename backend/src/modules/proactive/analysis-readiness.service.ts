import { Injectable, Logger } from '@nestjs/common';

import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { AnalysisRequestService } from '../findings/analysis-request.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import type { PolicyConfig } from './policy/config.js';
import { ProactiveStore } from './proactive-store.js';
import { RelationshipFindingService } from '../cross-condition/relationship/relationship-finding.service.js';

/**
 * Analysis readiness (M14.4 D21, the bridge to cross-condition intelligence): when she has chosen "ready to look at together" items and her
 * findings are consented, the engine **asks the existing analysis request service** for an approved analysis that has no current finding yet.
 * Nothing is computed here: the findings pipeline decides whether her records are enough (it answers "not applicable" when they are not),
 * checks consent before reading anything, and writes the finding that the engine later notices like any other. Bounded: a few analyses per
 * pass, each at most once in a week for a woman, and a daily budget for everyone so the intelligence service is never flooded.
 */
@Injectable()
export class AnalysisReadinessService {
  private readonly logger = new Logger(AnalysisReadinessService.name);

  constructor(
    private readonly registry: AnalysisRegistry,
    private readonly requests: AnalysisRequestService,
    private readonly store: ProactiveStore,
    private readonly findings: FindingsReadService,
    private readonly links: RelationshipFindingService,
  ) {}

  /** How many analyses were asked for in this pass. Never throws: a failure here must not stop the pass that notices findings. */
  async requestFor(userId: string, now: Date, cfg: PolicyConfig, runId?: string): Promise<number> {
    // links across her records: a first one is never made by a recalculation, so the daily pass looks for them
    try {
      await this.links.refresh(userId, now.toISOString().slice(0, 10));
    } catch (error) {
      this.logger.warn({ msg: 'cross-condition refresh failed', error: error instanceof Error ? error.name : 'unknown' });
    }
    try {
      const budgetLeft = cfg.analysis.dailyBudget - (await this.store.analysisRequestsOn(now));
      if (budgetLeft <= 0) return 0;
      const keys = [...new Set(this.registry.all().map((definition) => definition.key))].sort();
      const recent = await this.store.recentAnalysisRequests(userId, new Date(now.getTime() - cfg.analysis.repeatDays * 86_400_000));
      const have = new Set((await this.findings.list(userId, { take: 200 })).map((finding) => finding.analysisKey));
      let asked = 0;
      for (const key of keys) {
        if (asked >= Math.min(cfg.analysis.perRun, budgetLeft)) break;
        if (have.has(key) || recent.has(key)) continue;
        // recorded first: a crash after asking never asks again within the period
        await this.store.logDecision({ userId, day: now, kind: 'ANALYSIS_READY', outcome: 'HELD', reasons: ['ANALYSIS_REQUESTED', `ANALYSIS_${key}`], policyVersion: cfg.version, runId });
        asked += 1;
        const outcome = await this.requests.run(userId, key);
        this.logger.log({ msg: 'analysis requested by the proactive engine', analysis: key, outcome: outcome.status });
      }
      return asked;
    } catch (error) {
      this.logger.warn({ msg: 'analysis readiness failed', error: error instanceof Error ? error.name : 'unknown' });
      return 0;
    }
  }
}
