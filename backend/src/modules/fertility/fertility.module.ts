import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConditionCatalogueModule } from '../condition-modules/condition-catalogue.js';
import { CycleCalendarModule } from '../cycle-calendar/cycle-calendar.module.js';
import { CyclePredictionsModule } from '../cycle-predictions/cycle-predictions.module.js';
import { HealthTimelineModule } from '../health-timeline/health-timeline.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { FertilityRecordsController } from './fertility-records.controller.js';
import { FertilityRecordsService } from './fertility-records.service.js';
import { FertilityController } from './fertility.controller.js';
import { FertilityService } from './fertility.service.js';

/** The fertility journey's view (M7.5). Its view reads shared records; its conception records are its own. */
@Module({
  imports: [AuditModule, IdempotencyModule, AccessControlModule, AuthenticationModule, ConditionCatalogueModule, CycleCalendarModule, CyclePredictionsModule, HealthTimelineModule, OnboardingModule],
  controllers: [FertilityController, FertilityRecordsController],
  providers: [FertilityService, FertilityRecordsService],
  exports: [FertilityRecordsService],
})
export class FertilityModule {}
