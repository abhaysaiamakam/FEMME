import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { HealthRecordsModule } from '../health-records/health-records.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { LifeStageController } from './life-stage.controller.js';
import { LifeStageService } from './life-stage.service.js';

/** Her life stage and its read interface (M12.1). The stage is one input among her conditions, goals, journeys and preferences; it hides none of them. */
@Module({
  imports: [AuditModule, AuthenticationModule, IdempotencyModule, HealthRecordsModule],
  controllers: [LifeStageController],
  providers: [LifeStageService],
  exports: [LifeStageService],
})
export class LifeStageModule {}
