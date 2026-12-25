import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { FindingsModule } from '../findings/findings.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { ThyroidSummaryService } from './thyroid-summary.service.js';
import { ThyroidController } from './thyroid.controller.js';

/** The thyroid module's summary (M10.5). Its page and report come from the condition framework; it owns no records. */
@Module({
  imports: [AuthenticationModule, ConditionCatalogueModule, FindingsModule, OnboardingModule],
  controllers: [ThyroidController],
  providers: [ThyroidSummaryService],
})
export class ThyroidModule {}
