import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';

import { CyclePredictionsController } from './cycle-predictions.controller.js';
import { FirstEstimateService } from './first-estimate.service.js';
import { PhaseEstimateService } from './phase-estimate.service.js';
import { CyclePredictionsService } from './cycle-predictions.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
    ConsentModule,
    OutboxModule,
    FindingsModule,
    GovernanceModule,
  ],
  controllers: [CyclePredictionsController],
  providers: [CyclePredictionsService, FirstEstimateService, PhaseEstimateService],
  exports: [CyclePredictionsService, FirstEstimateService],
})
export class CyclePredictionsModule {}