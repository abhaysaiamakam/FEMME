import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { FeedingController } from './feeding.controller.js';
import { FeedingService } from './feeding.service.js';
import { PostpartumOverviewService } from './postpartum-overview.service.js';
import { PostpartumController } from './postpartum.controller.js';

/** The feeding log and the recovery overview after a birth (H3 stage C). */
@Module({
  imports: [AuditModule, AuthenticationModule, GovernanceModule, IdempotencyModule],
  controllers: [FeedingController, PostpartumController],
  exports: [FeedingService],
  providers: [FeedingService, PostpartumOverviewService],
})
export class PostpartumModule {}
