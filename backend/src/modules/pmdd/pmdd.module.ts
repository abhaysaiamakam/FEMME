import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { PmddDaysController, PmddSummaryController } from './pmdd-days.controller.js';
import { PmddDaysService } from './pmdd-days.service.js';

/** Her private daily PMDD entries (M10.8). The page and report come from the condition framework. */
@Module({
  imports: [AuditModule, AuthenticationModule, ConditionCatalogueModule, IdempotencyModule, OnboardingModule],
  controllers: [PmddDaysController, PmddSummaryController],
  providers: [PmddDaysService],
  exports: [PmddDaysService],
})
export class PmddModule {}
