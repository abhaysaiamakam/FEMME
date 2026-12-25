import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AnalysisRegistry } from './analysis-registry.js';
import { deletionGeneration } from './deletion-generation.js';
import { FindingsComputeService } from './findings-compute.service.js';
import { RecalculationService } from './recalculation.service.js';

export type AnalysisRequestOutcome =
  | { status: 'COMPUTED'; findingIds: string[] }
  | { status: 'NOT_NEEDED' }
  | { status: 'ANALYSIS_NOT_REGISTERED' }
  | { status: 'NOT_AUTHORIZED'; reason: string }
  | { status: 'INVALIDATED'; reason: 'DELETED_SINCE_STARTED' };

/**
 * A first computation for an owner who has no current finding of an analysis (M7.2, plan D11): a new record, or a
 * new consent, asked for one. Idempotent and safe to run twice: it does nothing for a slot that already has a
 * current finding, and nothing at all without consent (the compute service checks consent before reading anything).
 */
@Injectable()
export class AnalysisRequestService {
  private readonly logger = new Logger(AnalysisRequestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: AnalysisRegistry,
    private readonly compute: FindingsComputeService,
    private readonly recalculation: RecalculationService,
  ) {}

  /** `asked` is the deletion generation when a queued request was recorded; a request made now reads it here, first. */
  async run(userId: string, analysisKey: string, asked?: number): Promise<AnalysisRequestOutcome> {
    const now = await deletionGeneration(this.prisma, userId, analysisKey);
    // recorded before her latest deletion: it asks for nothing any more
    if (asked !== undefined && asked !== now) return { status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' };
    const generation = asked ?? now;
    const definition = this.registry.latest(analysisKey);
    if (!definition) return { status: 'ANALYSIS_NOT_REGISTERED' };

    const written: string[] = [];
    for (const findingType of definition.findingTypes) {
      const latest = await this.prisma.finding.findFirst({
        where: { userId, analysisKey, findingType, subjectKey: '', status: { in: ['CURRENT', 'STALE'] } },
        orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, status: true },
      });
      if (latest?.status === 'CURRENT') continue;
      if (latest) {
        // A stale finding is recalculated (for example after consent was given again); recalculation is idempotent.
        const redone = await this.recalculation.recalculate(latest.id, generation);
        if (redone.status === 'NOT_AUTHORIZED' || redone.status === 'INVALIDATED') return redone;
        if (redone.status === 'RECALCULATED') written.push(redone.findingId);
        continue;
      }
      const outcome = await this.compute.compute(userId, analysisKey, { findingType }, generation);
      if (outcome.status === 'INVALIDATED') return outcome;
      if (outcome.status === 'NOT_APPLICABLE') continue;
      if (outcome.status === 'NOT_AUTHORIZED') {
        this.logger.log({ msg: 'analysis request skipped: not authorised', analysis: analysisKey, reason: outcome.reason });
        return outcome;
      }
      written.push(outcome.findingId);
    }
    return written.length ? { status: 'COMPUTED', findingIds: written } : { status: 'NOT_NEEDED' };
  }
}
