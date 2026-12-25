import { ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { AnalysisRequestService } from '../findings/analysis-request.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { THYROID_MONTHLY_ANALYSIS, THYROID_MONTHLY_KEY } from './thyroid-monthly.analysis.js';

/** Her monthly summary: a finding, computed when she asks and recalculated when its records change (INT-020). */
@Injectable()
export class ThyroidSummaryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly registry: AnalysisRegistry,
    private readonly requests: AnalysisRequestService,
    private readonly findings: FindingsReadService,
  ) {}

  onModuleInit(): void {
    this.registry.register(THYROID_MONTHLY_ANALYSIS);
  }

  async summary(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      if (!this.catalogue.open('thyroid') || !(await this.selection.isEnabled(tx, userId, 'thyroid'))) throw new NotFoundException('Module not found');
    });
    const outcome = await this.requests.run(userId, THYROID_MONTHLY_KEY);
    if (outcome.status === 'NOT_AUTHORIZED') throw new ForbiddenException('Unable to calculate the summary');
    const [finding] = (await this.findings.list(userId, { analysisKey: THYROID_MONTHLY_KEY })).filter((item) => item.status === 'CURRENT');
    return {
      ...(this.catalogue.release('thyroid') === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      summary: finding ?? null,
    };
  }
}
