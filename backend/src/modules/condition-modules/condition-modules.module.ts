import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { HealthTimelineModule } from '../health-timeline/health-timeline.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { ConditionCatalogueModule } from './condition-catalogue.js';
import { ConditionModulesController } from './condition-modules.controller.js';
import { ConditionRecordsService } from './condition-records.service.js';

/** The condition module framework (M10.2). It reads shared records and owns none. */
@Module({
  imports: [AuthenticationModule, ConditionCatalogueModule, HealthTimelineModule, OnboardingModule],
  controllers: [ConditionModulesController],
  providers: [ConditionRecordsService],
  exports: [ConditionRecordsService],
})
export class ConditionModulesModule {}
