import { ForbiddenException, HttpStatus, Injectable, ServiceUnavailableException, type OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { CrossConditionDataLayer } from '../cross-condition/cross-condition-data-layer.service.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { deletionGeneration } from '../findings/deletion-generation.js';
import { FindingsComputeService, type ComputeOutcome } from '../findings/findings-compute.service.js';
import { DISCOVERY_ANALYSIS_KEY } from '../findings/findings.constants.js';
import { IntelligenceUnavailableError } from '../reproductive-analysis/intelligence-client.js';
import { createDiscoveryFindingAnalysis, DISCOVERY_FINDING_TYPE } from './discovery-finding.analysis.js';
import { searchModeNow } from './eligibility.js';
import { PatternDiscoveryService } from './pattern-discovery.service.js';
import type { DiscoverySpec } from './discovery-contract.js';

export interface PatternSearchState {
  /** Whether she has turned it on. Off until she does. */
  on: boolean;
  /** Whether there is an approved search to run at all. */
  available: boolean;
  findingId: string | null;
}

export interface SearchRun {
  /** `NOT_ELIGIBLE`: the search is for women whose periods have stopped, and her records do not show that of her. */
  status: 'UPDATED' | 'UNCHANGED' | 'OFF' | 'NOT_AVAILABLE' | 'NOT_PERMITTED' | 'NOT_ELIGIBLE';
  findingId: string | null;
}

/**
 * Her opt-in to the search of her own records and the one finding it keeps (M11.6 stage C, plan D7). **Nothing is
 * searched for a woman who has not turned it on.** Turning it off stops the search and hides what it found; deleting the
 * finding is hers, like any finding. No notification is sent and no staff member can see anything of it (D8).
 */
@Injectable()
export class PatternSearchService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
    private readonly registry: AnalysisRegistry,
    private readonly compute: FindingsComputeService,
    private readonly layer: CrossConditionDataLayer,
    private readonly discovery: PatternDiscoveryService,
  ) {}

  onModuleInit(): void {
    this.registry.register(createDiscoveryFindingAnalysis(this.prisma, this.layer, this.discovery));
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async state(userId: string): Promise<PatternSearchState> {
    await this.prisma.$transaction((tx) => this.authorize(tx, userId, 'READ'));
    const on = (await this.prisma.patternSearchSetting.count({ where: { userId } })) > 0;
    const definition = await this.discovery.definition(this.today());
    // nothing is pointed to while her consent for it is withdrawn (amendment 2, B9)
    // ... or when she is no longer one of those searched
    const shown = on && definition.status === 'READY' && (await this.layer.permitted(userId)) && (await this.searched(userId, definition.spec));
    const latest = shown && definition.status === 'READY' ? await this.latest(userId, definition.rule.id) : null;
    return { on, available: definition.status === 'READY', findingId: latest?.id ?? null };
  }

  async turnOn(userId: string): Promise<PatternSearchState> {
    await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'CREATE');
      const row = await tx.patternSearchSetting.upsert({ where: { userId }, create: { userId }, update: {} });
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'HEALTH_SETTING', resourceId: row.id, metadata: { operation: 'health_setting_changed' } }, tx);
    });
    return this.state(userId);
  }

  async turnOff(userId: string): Promise<PatternSearchState> {
    await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, 'DELETE');
      const removed = (await tx.patternSearchSetting.deleteMany({ where: { userId } })).count;
      if (removed) await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'HEALTH_SETTING', resourceId: userId, metadata: { operation: 'health_setting_removed' } }, tx);
    });
    return this.state(userId);
  }

  /** Searches now, if she has it on. Asking again the same day changes nothing while nothing of hers has changed. */
  async run(userId: string): Promise<SearchRun> {
    await this.allow(userId, 'CREATE');
    if (!(await this.prisma.patternSearchSetting.count({ where: { userId } }))) return { status: 'OFF', findingId: null };
    // the number first, then what there is to calculate (Amendment 2, B3)
    const generation = await deletionGeneration(this.prisma, userId, DISCOVERY_ANALYSIS_KEY);
    const definition = await this.discovery.definition(this.today());
    if (definition.status !== 'READY') return { status: 'NOT_AVAILABLE', findingId: null };
    if (!(await this.layer.permitted(userId))) return { status: 'NOT_PERMITTED', findingId: null };

    const latest = await this.latest(userId, definition.rule.id);
    if (latest?.status === 'CURRENT' && latest.computedAt.toISOString().slice(0, 10) === this.today()) return { status: 'UNCHANGED', findingId: latest.id };

    let outcome: ComputeOutcome;
    try {
      outcome = await this.compute.compute(userId, DISCOVERY_ANALYSIS_KEY, { findingType: DISCOVERY_FINDING_TYPE }, generation);
    } catch (error) {
      if (!(error instanceof IntelligenceUnavailableError)) throw error;
      throw new ServiceUnavailableException({ statusCode: HttpStatus.SERVICE_UNAVAILABLE, error: 'PATTERN_SEARCH_UNAVAILABLE', message: 'The search cannot run just now. Your records are not affected.' });
    }
    if (outcome.status === 'WRITTEN') return { status: 'UPDATED', findingId: outcome.findingId };
    // she turned it off while it ran
    if (!(await this.prisma.patternSearchSetting.count({ where: { userId } }))) return { status: 'OFF', findingId: null };
    // otherwise the calculation's own gates refused: no statement or too recent, a later period, or a pregnancy with no start date
    return { status: outcome.status === 'NOT_AUTHORIZED' ? 'NOT_PERMITTED' : outcome.status === 'NOT_APPLICABLE' ? 'NOT_ELIGIBLE' : 'NOT_AVAILABLE', findingId: null };
  }

  /** Her newest finding under this definition. */
  private latest(userId: string, ruleVersionId: string) {
    return this.prisma.finding.findFirst({
      where: { userId, analysisKey: DISCOVERY_ANALYSIS_KEY, status: { in: ['CURRENT', 'STALE'] }, pins: { some: { ruleVersionId } } },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, status: true, computedAt: true },
    });
  }

  private async searched(userId: string, spec: DiscoverySpec): Promise<boolean> {
    return (await searchModeNow(this.prisma, userId, spec, this.today())) !== null;
  }

  private allow(userId: string, action: AuthorizationAction): Promise<void> {
    return this.prisma.$transaction((tx) => this.authorize(tx, userId, action));
  }

  private async authorize(tx: Prisma.TransactionClient, userId: string, action: AuthorizationAction): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId, ownerId: userId, resourceType: 'HEALTH_SETTING', resourceId: userId, action, requiredScope: 'INTELLIGENCE_INSIGHTS', purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new ForbiddenException('Unable to access the pattern search');
  }
}
