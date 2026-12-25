import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AnalysisRegistry } from './analysis-registry.js';
import { IntelligenceMetrics } from './intelligence-metrics.service.js';
import { FindingsComputeService } from './findings-compute.service.js';
import { deletionGeneration } from './deletion-generation.js';

export type RecalculationOutcome =
  | { status: 'RECALCULATED'; findingId: string }
  | { status: 'GONE' }
  | { status: 'NOT_STALE' }
  | { status: 'ANALYSIS_NOT_REGISTERED' }
  | { status: 'NOT_AUTHORIZED'; reason: string }
  | { status: 'INVALIDATED'; reason: 'DELETED_SINCE_STARTED' }
  | { status: 'NOT_APPLICABLE' };

/**
 * Recalculation of one stale finding (OPS-030, HDF-022). Idempotent: a finding that is no longer stale
 * (already superseded by an earlier delivery, or removed with her account) is left alone. It runs as the
 * owner under the analysis's consent purpose; without consent the finding stays STALE, never shown as
 * current (plan §3.4, D9). The new finding supersedes the old one in one transaction.
 */
@Injectable()
export class RecalculationService {
  private readonly logger = new Logger(RecalculationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: AnalysisRegistry,
    private readonly compute: FindingsComputeService,
    private readonly metrics: IntelligenceMetrics,
  ) {}

  /** `asked` is given when a request that started earlier is doing the recalculating. */
  async recalculate(findingId: string, asked?: number): Promise<RecalculationOutcome> {
    const finding = await this.prisma.finding.findUnique({
      where: { id: findingId },
      select: { id: true, userId: true, status: true, analysisKey: true, findingType: true, subjectKey: true },
    });
    if (!finding) return { status: 'GONE' };
    if (finding.status !== 'STALE') return { status: 'NOT_STALE' };
    // M11.4 Amendment 2: the number first, then the finding once more. A deletion before the number leaves no finding to
    // find; one after it moves the number, and the writer refuses.
    const generation = asked ?? (await deletionGeneration(this.prisma, finding.userId, finding.analysisKey));
    if (!(await this.prisma.finding.count({ where: { id: findingId, status: 'STALE' } }))) return { status: 'GONE' };
    if (!this.registry.latest(finding.analysisKey)) {
      this.metrics.count('analysis_not_registered');
      this.logger.error({ msg: 'stale finding has no registered analysis', findingId, analysis: finding.analysisKey });
      return { status: 'ANALYSIS_NOT_REGISTERED' };
    }

    const outcome = await this.compute.compute(finding.userId, finding.analysisKey, {
      findingType: finding.findingType,
      subjectKey: finding.subjectKey,
    }, generation);
    if (outcome.status === 'INVALIDATED' || outcome.status === 'NOT_APPLICABLE') return outcome;
    if (outcome.status === 'NOT_AUTHORIZED') {
      this.metrics.count('recalculation_skipped_not_authorized');
      this.logger.log({ msg: 'recalculation skipped: not authorised', findingId, reason: outcome.reason });
      return outcome;
    }
    return { status: 'RECALCULATED', findingId: outcome.findingId };
  }
}
