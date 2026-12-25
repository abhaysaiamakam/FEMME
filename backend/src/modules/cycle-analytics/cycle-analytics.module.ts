import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { ReproductiveAnalysisModule } from '../reproductive-analysis/reproductive-analysis.module.js';
import { CycleAnalyticsController } from './cycle-analytics.controller.js';
import { CycleAnalyticsService } from './cycle-analytics.service.js';
import { CyclePatternsService } from './cycle-patterns.service.js';

@Module({
  imports: [AuthenticationModule, AccessControlModule, ConsentModule, GovernanceModule, OutboxModule, ReproductiveAnalysisModule],
  controllers: [CycleAnalyticsController],
  providers: [CycleAnalyticsService, CyclePatternsService],
  exports: [CycleAnalyticsService, CyclePatternsService],
})
export class CycleAnalyticsModule {}
