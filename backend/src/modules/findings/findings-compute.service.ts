import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { isServiceAnalysis, NothingToKeep, type AnalysisRunInput, type AnalysisRunOutput, type JsonValue, type PinnedRule } from './analysis-definition.js';
import { AnalysisRegistry } from './analysis-registry.js';
import { IntelligenceMetrics } from './intelligence-metrics.service.js';
import { DeletedSinceStarted } from './deletion-generation.js';
import { EVIDENCE_DECLARATIONS } from './evidence/declarations.js';
import type { Contributor, ServiceTrace } from './evidence/types.js';
import { FindingInputReader } from './finding-input-reader.js';
import { FindingWriter, isInputChangedDuringCalculation } from './finding-writer.service.js';
import { FINDINGS_CLOCK, MAX_COMPUTE_ATTEMPTS, SUBJECT_KEY_PATTERN, type FindingsClock } from './findings.constants.js';

export type ComputeOutcome =
  | { status: 'WRITTEN'; findingId: string; supersededId: string | null }
  | { status: 'NOT_AUTHORIZED'; reason: string }
  /** She deleted findings of this analysis after it started: nothing was written, and it is not tried again. */
  | { status: 'INVALIDATED'; reason: 'DELETED_SINCE_STARTED' }
  /** The analysis's own gates are not met: nothing was read into a finding and nothing was written. */
  | { status: 'NOT_APPLICABLE' };

export interface ComputeSlot {
  findingType: string;
  /** Distinguishes several live findings of one type (for example one per relationship). */
  subjectKey?: string;
}

/**
 * Runs one registered analysis for one owner and stores the finding (INT-001, INT-020). Everything here is
 * deterministic and has no AI dependency. It acts as the owner under the analysis's consent purpose and
 * scopes: without consent nothing runs and nothing is written (plan §3.4, D9).
 */
@Injectable()
export class FindingsComputeService {
  private readonly logger = new Logger(FindingsComputeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: AnalysisRegistry,
    private readonly reader: FindingInputReader,
    private readonly writer: FindingWriter,
    private readonly rules: RuleRegistryService,
    private readonly accessControl: AccessControlService,
    @Inject(FINDINGS_CLOCK) private readonly clock: FindingsClock,
    private readonly metrics: IntelligenceMetrics,
  ) {}

  /**
   * What the finding counted and left out (M11.4). Records set aside as duplicates were never handed to the analysis;
   * they are listed as left out all the same. Null when the analysis declares nothing.
   */
  private async evidence(userId: string, key: string, input: AnalysisRunInput, output: AnalysisRunOutput, trace: ServiceTrace | null): Promise<Contributor[] | null> {
    const stated = EVIDENCE_DECLARATIONS[key]?.contributors(input, output, trace) ?? null;
    if (!stated) return null;
    const setAside = await this.reader.setAsideIds(userId, trace?.tables ?? input.tables.map((table) => table.table));
    return [...stated, ...setAside.map(({ table, id }): Contributor => ({ table, recordId: id, role: 'LEFT_OUT', reason: 'SET_ASIDE_AS_DUPLICATE', count: null, unit: null }))];
  }

  /**
   * `generation` is the deletion generation when this calculation was asked for. It has no default, so that no caller
   * can leave it out (M11.4 Amendment 2, B3).
   */
  async compute(userId: string, analysisKey: string, slot: ComputeSlot, generation: number): Promise<ComputeOutcome> {
    const definition = this.registry.latest(analysisKey);
    if (!definition) throw new NotFoundException('Analysis not registered');
    if (!definition.findingTypes.includes(slot.findingType)) throw new BadRequestException('Unknown finding type for this analysis');
    const subjectKey = slot.subjectKey ?? '';
    if (!SUBJECT_KEY_PATTERN.test(subjectKey)) throw new BadRequestException('Malformed subject key');

    const authorization = await this.prisma.$transaction((tx) =>
      this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'FINDING',
        resourceId: `${definition.key}@${definition.version}`,
        action: 'CREATE',
        requiredScopes: [...definition.scopes],
        purpose: definition.purpose,
      }),
    );
    if (!authorization.authorized) return { status: 'NOT_AUTHORIZED', reason: authorization.reason ?? 'DENIED' };

    for (let attempt = 1; ; attempt += 1) {
      const evaluationDate = this.clock.now().toISOString().slice(0, 10);
      const plan = definition.plan ? await definition.plan(userId, { findingType: slot.findingType, subjectKey }, evaluationDate) : null;
      if (definition.plan && !plan) return { status: 'NOT_APPLICABLE' };
      const pinned: PinnedRule[] = [];
      const ruleVersionIds: string[] = [];
      for (const ref of plan ? plan.rules : definition.rules) {
        const rule = await this.rules.get(ref.key, ref.version);
        // A retired version may still be read to explain history, but never drives a new finding (GOV-033).
        if (rule.status !== 'APPROVED') throw new BadRequestException('A rule this analysis reads is no longer approved');
        pinned.push({ key: rule.key, version: rule.version, kind: rule.kind, definitionSha256: rule.definitionSha256, parameters: rule.parameters as JsonValue });
        ruleVersionIds.push(rule.id);
      }

      const context = this.reader.context(userId);
      if (plan) await plan.collect(context);
      else await definition.collect(context, { findingType: slot.findingType, subjectKey });
      const input: AnalysisRunInput = {
        evaluationDate,
        findingType: slot.findingType,
        subjectKey,
        rules: pinned,
        records: [...context.records.values()],
        tables: [...context.tables.values()],
      };
      try {
        let trace: ServiceTrace | null = null;
        const output: AnalysisRunOutput = isServiceAnalysis(definition)
          ? await definition.runAsync(structuredClone(input), (records) => { trace = records; })
          : definition.run(structuredClone(input));
        const evidence = await this.evidence(userId, definition.key, input, output, trace);
        const written = await this.writer.write({ userId, definition, input, output, ruleVersionIds, evidence, generation });
        this.metrics.count(output.outcome === 'RESULT' ? 'finding_written' : 'finding_insufficient_data');
        return { status: 'WRITTEN', findingId: written.id, supersededId: written.supersededId };
      } catch (error) {
        if (error instanceof NothingToKeep) return { status: 'NOT_APPLICABLE' };
        if (error instanceof DeletedSinceStarted) {
          this.logger.log({ msg: 'calculation dropped: findings deleted since it started' });
          return { status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' };
        }
        if (isInputChangedDuringCalculation(error) && attempt < MAX_COMPUTE_ATTEMPTS) {
          this.metrics.count('input_changed_retry');
          this.logger.warn({ msg: 'inputs changed during calculation; recomputing', analysis: definition.key, attempt });
          continue;
        }
        this.metrics.count('calculation_failed');
        throw error;
      }
    }
  }
}
