import { ForbiddenException, Injectable, OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { AnalysisRequestService } from '../findings/analysis-request.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { SkinHairService } from './skin-hair.service.js';
import { PCOS_MONTHLY_ANALYSIS, PCOS_MONTHLY_KEY } from './pcos-monthly.analysis.js';

/** Her monthly summary: a finding, computed when she asks and recalculated when its records change (INT-020). */
@Injectable()
export class PcosSummaryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SkinHairService,
    private readonly catalogue: ConditionCatalogue,
    private readonly registry: AnalysisRegistry,
    private readonly requests: AnalysisRequestService,
    private readonly findings: FindingsReadService,
  ) {}

  onModuleInit(): void {
    this.registry.register(PCOS_MONTHLY_ANALYSIS);
  }

  async summary(userId: string) {
    await this.prisma.$transaction((tx) => this.access.assertOpen(tx, userId));
    const outcome = await this.requests.run(userId, PCOS_MONTHLY_KEY);
    if (outcome.status === 'NOT_AUTHORIZED') throw new ForbiddenException('Unable to calculate the summary');
    const [finding] = (await this.findings.list(userId, { analysisKey: PCOS_MONTHLY_KEY })).filter((item) => item.status === 'CURRENT');
    return {
      ...(this.catalogue.release('pcos') === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      // Null only if a record changed while this was being read: asking again gives the new one.
      summary: finding ?? null,
    };
  }
}
