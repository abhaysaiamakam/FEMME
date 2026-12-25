import { Injectable, Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { UnrecoverableError, type Job } from 'bullmq';

import { AnalysisRequestService } from './analysis-request.service.js';
import { ANALYSIS_RECALCULATION_QUEUE, ANALYSIS_REQUEST_JOB, ID_PATTERN, KEY_PATTERN } from './findings.constants.js';
import { IntelligenceMetrics } from './intelligence-metrics.service.js';
import { RecalculationService } from './recalculation.service.js';

export interface RecalculationJobData {
  findingId: string;
}

/** Worker of the recalculation queue. Job data is one finding identifier, never health data (ADR-023). */
@Injectable()
@Processor(ANALYSIS_RECALCULATION_QUEUE, { concurrency: 2 })
export class AnalysisRecalculationProcessor extends WorkerHost {
  private readonly logger = new Logger(AnalysisRecalculationProcessor.name);

  constructor(
    private readonly recalculation: RecalculationService,
    private readonly requests: AnalysisRequestService,
    private readonly metrics: IntelligenceMetrics,
  ) {
    super();
  }

  /** A job that failed (every attempt is counted); the aggregate is on the staff status route (OPS-026). */
  @OnWorkerEvent('failed')
  onFailed(): void {
    this.metrics.count('recalculation_failed');
  }

  async process(job: Job<RecalculationJobData>): Promise<{ status: string }> {
    if (job.name === ANALYSIS_REQUEST_JOB) return this.processRequest(job as unknown as Job<unknown>);
    const data = job.data as unknown;
    const findingId = (data as { findingId?: unknown } | null)?.findingId;
    if (typeof findingId !== 'string' || !ID_PATTERN.test(findingId)) throw new UnrecoverableError('INVALID_RECALCULATION_JOB');

    const outcome = await this.recalculation.recalculate(findingId);
    // A stale finding that no analysis can recompute is a defect to see, not to retry.
    if (outcome.status === 'ANALYSIS_NOT_REGISTERED') throw new UnrecoverableError('ANALYSIS_NOT_REGISTERED');
    this.logger.log({ msg: 'recalculation finished', jobId: job.id, status: outcome.status });
    return { status: outcome.status };
  }

  /** A first computation for an owner and an analysis; the job carries two identifiers and nothing else. */
  private async processRequest(job: Job<unknown>): Promise<{ status: string }> {
    const data = job.data as { userId?: unknown; analysisKey?: unknown; generation?: unknown } | null;
    if (typeof data?.userId !== 'string' || !ID_PATTERN.test(data.userId) || typeof data.analysisKey !== 'string' || !KEY_PATTERN.test(data.analysisKey)) {
      throw new UnrecoverableError('INVALID_ANALYSIS_REQUEST_JOB');
    }
    // a request with no number was recorded while she had deleted nothing
    const generation = typeof data.generation === 'string' && /^[0-9]{1,9}$/.test(data.generation) ? Number(data.generation) : 0;
    const outcome = await this.requests.run(data.userId, data.analysisKey, generation);
    // An analysis that is not registered (for example fertility estimates, until a rule is approved) is not an error.
    this.logger.log({ msg: 'analysis request finished', jobId: job.id, status: outcome.status });
    return { status: outcome.status };
  }
}
