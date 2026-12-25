import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { FindingsModule } from '../findings/findings.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { PcosSummaryService } from './pcos-summary.service.js';
import { PcosController } from './pcos.controller.js';
import { SkinHairService } from './skin-hair.service.js';

/** The PCOS module's own records and summary (M10.4). Its page and report come from the condition framework. */
@Module({
  imports: [AuthenticationModule, AuditModule, ConditionCatalogueModule, FindingsModule, OnboardingModule],
  controllers: [PcosController],
  providers: [SkinHairService, PcosSummaryService],
  exports: [SkinHairService],
})
export class PcosModule {}
