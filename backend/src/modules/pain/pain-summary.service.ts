import { ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { AnalysisRequestService } from '../findings/analysis-request.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { PAIN_MODULES } from './pain-access.service.js';
import { PAIN_ANALYSES, painSummaryKey } from './pain-monthly.analysis.js';

/** Her monthly summaries for the two pain modules: findings, recalculated when their records change (INT-020). */
@Injectable()
export class PainSummaryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly registry: AnalysisRegistry,
    private readonly requests: AnalysisRequestService,
    private readonly findings: FindingsReadService,
  ) {}

  onModuleInit(): void {
    for (const module of PAIN_MODULES) this.registry.register(PAIN_ANALYSES[module]());
  }

  async summary(userId: string, module: (typeof PAIN_MODULES)[number]) {
    await this.prisma.$transaction(async (tx) => {
      if (!this.catalogue.open(module) || !(await this.selection.isEnabled(tx, userId, module))) throw new NotFoundException('Module not found');
    });
    const key = painSummaryKey(module);
    const outcome = await this.requests.run(userId, key);
    if (outcome.status === 'NOT_AUTHORIZED') throw new ForbiddenException('Unable to calculate the summary');
    const [finding] = (await this.findings.list(userId, { analysisKey: key })).filter((item) => item.status === 'CURRENT');
    return {
      ...(this.catalogue.release(module) === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      summary: finding ?? null,
    };
  }
}
