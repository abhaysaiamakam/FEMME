import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ContentServingService } from '../governance/content-serving.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withProvenance } from '../health-records/record-markers.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { parseContractionThreshold, summariseContractions, type ContractionThreshold } from './contraction-pattern.js';
import type { CreateContractionDto } from './pregnancy-tools.dto.js';
import { timedRange } from './timed-instants.js';
import { CONTRACTIONS_GUIDANCE_KEY, guidanceFor } from './urgent-guidance.js';

export const CONTRACTION_RULE_KEY = 'contraction-guidance-threshold';
export const MAX_CONTRACTIONS = 3000;
/** An engineering limit on one timed contraction, not a clinical value. */
const MAX_CONTRACTION_MINUTES = 60;
/** How far back the pattern looks: an engineering window for one labour, not a clinical value. */
const WINDOW_HOURS = 24;

/**
 * Her timed contractions (H3, PRG-041). Duration and interval are worked out to the second when she reads them. **The limits that raise
 * "contact your maternity unit" come only from an approved rule**; with none approved, nothing is said about the pattern (the plain
 * "contact your unit if worried" line is always present). The pattern never tells her she can wait.
 */
@Injectable()
export class ContractionsService {
  private readonly logger = new Logger(ContractionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly rules: RuleRegistryService,
    private readonly content: ContentServingService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  private async threshold(): Promise<{ parameters: ContractionThreshold; key: string; version: number } | null> {
    try {
      const rule = await this.rules.latestApproved(CONTRACTION_RULE_KEY);
      const parameters = rule.kind === 'THRESHOLD' ? parseContractionThreshold(rule.parameters) : null;
      if (!parameters) {
        this.logger.error({ msg: 'the contraction guidance stays inactive: the approved rule is unusable', rule: rule.key, version: rule.version });
        return null;
      }
      return { parameters, key: rule.key, version: rule.version };
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  /** Her contractions of the last day with the pattern. */
  async list(userId: string, pregnancyId: string) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const since = new Date(this.now().getTime() - WINDOW_HOURS * 3_600_000);
    const rows = await this.prisma.contraction.findMany({ where: { userId, pregnancyId, startedAt: { gte: since } }, orderBy: { startedAt: 'asc' }, take: 500 });
    const rule = await this.threshold();
    const summary = summariseContractions(rows, rule?.parameters ?? null);
    return {
      data: rows.map((row, index) => ({ id: row.id, ...summary.rows[index] })),
      summary: { count: summary.count, averageIntervalSeconds: summary.averageIntervalSeconds, averageDurationSeconds: summary.averageDurationSeconds, windowHours: WINDOW_HOURS },
      rule: rule ? { key: rule.key, version: rule.version } : null,
      patternReachesLimit: summary.reachesThreshold,
      guidance: await guidanceFor(this.content, CONTRACTIONS_GUIDANCE_KEY).then((item) => (summary.reachesThreshold ? item : { ...item, ...this.always() })),
    };
  }

  /** What is always shown with her contractions, whatever the pattern. */
  private always() {
    return { key: 'contact-if-worried', title: 'If you are worried', body: 'If you are worried at any time, or you think labour has started, contact your maternity unit, midwife or doctor. This app cannot tell you that you can wait.', source: 'FALLBACK' as const };
  }

  async create(userId: string, pregnancyId: string, dto: CreateContractionDto, claim?: IdempotencyClaim) {
    const range = timedRange(dto.startedAt, dto.endedAt, this.now(), MAX_CONTRACTION_MINUTES);
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      if ((await tx.contraction.count({ where: { userId, pregnancyId } })) >= MAX_CONTRACTIONS) throw new ConflictException('This pregnancy already holds as many contractions as are allowed');
      const row = await tx.contraction.create({ data: { userId, pregnancyId, ...range, ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'contraction_created');
      await recordIdempotency(tx, claim, row.id);
      return withProvenance({ id: row.id, pregnancyId, startedAt: row.startedAt, endedAt: row.endedAt, durationSeconds: Math.round((range.endedAt.getTime() - range.startedAt.getTime()) / 1000), source: row.source, verification: row.verification, inputChannel: row.inputChannel });
    });
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.contraction.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return withProvenance({ id: row.id, pregnancyId, startedAt: row.startedAt, endedAt: row.endedAt, durationSeconds: row.endedAt ? Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000) : null, source: row.source, verification: row.verification, inputChannel: row.inputChannel });
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.contraction.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'contraction_deleted');
      return { id, deleted: true };
    });
  }

  private async assertHers(db: Prisma.TransactionClient | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if (!(await db.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** The act only: no times. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'CONTRACTION', resourceId, metadata: { operation } }, tx);
  }
}
