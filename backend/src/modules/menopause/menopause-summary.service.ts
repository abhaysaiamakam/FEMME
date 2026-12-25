import { ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { AnalysisRequestService } from '../findings/analysis-request.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { MENOPAUSE_MONTHLY_ANALYSIS, MENOPAUSE_MONTHLY_KEY } from './menopause-monthly.analysis.js';

/** Her monthly summary: a finding, computed when she asks and recalculated when its records change (INT-020). */
@Injectable()
export class MenopauseSummaryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly registry: AnalysisRegistry,
    private readonly requests: AnalysisRequestService,
    private readonly findings: FindingsReadService,
  ) {}

  onModuleInit(): void {
    this.registry.register(MENOPAUSE_MONTHLY_ANALYSIS);
  }

  async summary(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      if (!this.catalogue.open('menopause') || !(await this.selection.isEnabled(tx, userId, 'menopause'))) throw new NotFoundException('Module not found');
    });
    const outcome = await this.requests.run(userId, MENOPAUSE_MONTHLY_KEY);
    if (outcome.status === 'NOT_AUTHORIZED') throw new ForbiddenException('Unable to calculate the summary');
    const [finding] = (await this.findings.list(userId, { analysisKey: MENOPAUSE_MONTHLY_KEY })).filter((item) => item.status === 'CURRENT');
    return {
      ...(this.catalogue.release('menopause') === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      summary: finding ?? null,
    };
  }
}
