import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { FindingsModule } from '../findings/findings.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { MenopauseSummaryService } from './menopause-summary.service.js';
import { MenopauseController } from './menopause.controller.js';

/** The perimenopause and menopause summary (M10.9). Its page and report come from the condition framework; it owns no records. */
@Module({
  imports: [AuthenticationModule, ConditionCatalogueModule, FindingsModule, OnboardingModule],
  controllers: [MenopauseController],
  providers: [MenopauseSummaryService],
})
export class MenopauseModule {}
