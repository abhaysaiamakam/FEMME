import { ForbiddenException, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { CYCLE_PATTERNS_ANALYSIS_KEY, PATTERN_FINDING_TYPES, PATTERN_LIMITATION } from '../reproductive-analysis/cycle-patterns.analysis.js';
import { deletionGeneration } from '../findings/deletion-generation.js';

type PatternState = 'CONSENT_REQUIRED' | 'WAITING' | 'AVAILABLE' | 'RECALCULATING' | 'WITHHELD';

/**
 * Her recurring patterns (REP-036), read from the findings store: each pattern kind is its own finding, current only
 * while its inputs are unchanged (a stale one says so and is never presented as current). Needs her CYCLE_INSIGHTS
 * consent to be computed; a pattern found before she withdraws stays visible to her (the purpose's withdrawal note).
 */
@Injectable()
export class CyclePatternsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly consent: ConsentService,
    private readonly outbox: OutboxService,
  ) {}

  private async authorizeRead(userId: string, tx: Parameters<AccessControlService['authorize']>[0]): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId, ownerId: userId, resourceType: 'CYCLE_PATTERN_COLLECTION', resourceId: userId, action: 'READ',
      requiredScope: 'REPRODUCTIVE_HEALTH', purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new ForbiddenException('Unable to access cycle patterns');
  }

  async getPatterns(userId: string) {
    const purpose = CONSENT_PURPOSES.CYCLE_INSIGHTS;
    const granted = (await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized;
    const rows = await this.prisma.$transaction(async (tx) => {
      await this.authorizeRead(userId, tx);
      return tx.finding.findMany({
        where: { userId, analysisKey: CYCLE_PATTERNS_ANALYSIS_KEY, subjectKey: '', status: { in: ['CURRENT', 'STALE'] } },
        orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, findingType: true, status: true, outcome: true, result: true, computedAt: true, staleSince: true, limitations: true, insufficientReasons: true },
      });
    });

    const patterns = Object.entries(PATTERN_FINDING_TYPES).map(([findingType, kind]) => {
      const live = rows.find((row) => row.findingType === findingType);
      let state: PatternState;
      if (!live) state = granted ? 'WAITING' : 'CONSENT_REQUIRED';
      else if (live.status === 'STALE') state = granted ? 'RECALCULATING' : 'CONSENT_REQUIRED';
      else state = live.outcome === 'RESULT' ? 'AVAILABLE' : 'WITHHELD';
      const detail = live?.status === 'CURRENT' && live.outcome === 'RESULT' && live.result && typeof live.result === 'object' && !Array.isArray(live.result) ? (live.result as Record<string, unknown>) : null;
      return {
        kind,
        state,
        reasons: live?.status === 'CURRENT' && live.outcome === 'INSUFFICIENT_DATA' ? live.insufficientReasons : [],
        present: detail ? detail.present === true : null,
        occurrences: detail ? detail.occurrences ?? null : null,
        cyclesConsidered: detail ? detail.cyclesConsidered ?? null : null,
        usualRangeLowDays: detail ? detail.usualRangeLowDays ?? null : null,
        usualRangeHighDays: detail ? detail.usualRangeHighDays ?? null : null,
        cycleDayFrom: detail ? detail.cycleDayFrom ?? null : null,
        cycleDayTo: detail ? detail.cycleDayTo ?? null : null,
        evidenceRecordIds: detail && Array.isArray(detail.evidenceRecordIds) ? detail.evidenceRecordIds : [],
        evidenceObservationIds: detail && Array.isArray(detail.evidenceObservationIds) ? detail.evidenceObservationIds : [],
        parameters: detail ? detail.parameters ?? null : null,
        finding: live ? { id: live.id, status: live.status, computedAt: live.computedAt.toISOString(), staleSince: live.staleSince?.toISOString() ?? null } : null,
        limitations: live?.limitations ?? [PATTERN_LIMITATION],
      };
    });
    return { consentGranted: granted, patterns };
  }

  /** Asks for a calculation when she has none current (idempotent: one request per minute; needs her CYCLE_INSIGHTS consent). */
  async requestRefresh(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId, ownerId: userId, resourceType: 'CYCLE_PATTERN_REFRESH', resourceId: userId, action: 'CREATE',
        requiredScope: 'REPRODUCTIVE_HEALTH', purpose: 'CYCLE_INSIGHTS',
      });
      if (!decision.authorized) throw new ForbiddenException('Unable to request cycle patterns');
      const current = await tx.finding.count({
        where: { userId, analysisKey: CYCLE_PATTERNS_ANALYSIS_KEY, subjectKey: '', status: 'CURRENT', findingType: { in: Object.keys(PATTERN_FINDING_TYPES) } },
      });
      if (current === Object.keys(PATTERN_FINDING_TYPES).length) return { requested: false, reason: 'ALREADY_CURRENT' as const };
      const minute = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      // M11.4 Amendment 2: a queued request carries the deletion generation it was recorded under.
      const generation = await deletionGeneration(tx, userId, CYCLE_PATTERNS_ANALYSIS_KEY);
      const queued = await this.outbox.enqueue(tx, {
        type: 'analysis.requested',
        // a request made after a deletion is not mistaken for one made before it
        dedupeKey: generation ? `${userId}-${CYCLE_PATTERNS_ANALYSIS_KEY}-${minute}-${generation}` : `${userId}-${CYCLE_PATTERNS_ANALYSIS_KEY}-${minute}`,
        payload: { userId, analysisKey: CYCLE_PATTERNS_ANALYSIS_KEY, ...(generation ? { generation: String(generation) } : {}) },
      });
      return { requested: true, alreadyQueued: !queued.created };
    });
  }
}
