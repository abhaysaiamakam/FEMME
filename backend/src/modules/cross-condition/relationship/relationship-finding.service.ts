import { Injectable, type OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AnalysisRegistry } from '../../findings/analysis-registry.js';
import { deletionGeneration } from '../../findings/deletion-generation.js';
import { FindingsComputeService, type ComputeOutcome } from '../../findings/findings-compute.service.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../../findings/findings.constants.js';
import { CrossConditionDataLayer } from '../cross-condition-data-layer.service.js';
import { createRelationshipFindingAnalysis, RELATIONSHIP_FINDING_TYPE } from './relationship-finding.analysis.js';
import { CrossConditionFeatureEngine } from './feature-engine.service.js';
import { RelationshipCatalog } from './relationship-catalog.service.js';

/**
 * Registers relationship findings and calculates them for one owner (M11.4, stage C). There is no route and nothing
 * calls `refresh` in the application: with no approved relationship there is nothing it could produce, and what should
 * ask for it is for the activation of a first relationship (M11.5).
 */
@Injectable()
export class RelationshipFindingService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: AnalysisRegistry,
    private readonly compute: FindingsComputeService,
    private readonly layer: CrossConditionDataLayer,
    private readonly catalog: RelationshipCatalog,
    private readonly engine: CrossConditionFeatureEngine,
  ) {}

  onModuleInit(): void {
    this.registry.register(createRelationshipFindingAnalysis(this.layer, this.catalog, this.engine));
  }

  /** One calculation for each relationship that may run for her today; nothing for any other. */
  async refresh(userId: string, evaluationDate: string): Promise<Array<{ relationship: string; outcome: ComputeOutcome['status'] }>> {
    // the number first, then what there is to calculate (Amendment 2, B3)
    const generation = await deletionGeneration(this.prisma, userId, RELATIONSHIP_ANALYSIS_KEY);
    const access = await this.layer.permitted(userId);
    if (!access) return [];
    const done: Array<{ relationship: string; outcome: ComputeOutcome['status'] }> = [];
    for (const item of await this.catalog.eligible(access.reports, evaluationDate)) {
      if (item.status !== 'RUNNABLE') continue;
      const slot = { findingType: RELATIONSHIP_FINDING_TYPE, subjectKey: item.relationship.key };
      const outcome = await this.compute.compute(userId, RELATIONSHIP_ANALYSIS_KEY, slot, generation);
      done.push({ relationship: item.relationship.key, outcome: outcome.status });
    }
    return done;
  }
}
