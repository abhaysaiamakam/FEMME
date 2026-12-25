import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { AppointmentsService } from './appointments.service.js';
import { ContractionsService } from './contractions.service.js';
import { MovementSessionsService } from './movement-sessions.service.js';
import { PlanItemsService } from './plan-items.service.js';
import { PregnancyOverviewService } from './pregnancy-overview.service.js';
import { AppointmentsController } from './appointments.controller.js';
import { PregnancyToolsController } from './pregnancy-tools.controller.js';

/** Appointments, baby-movement sessions, contraction timer, hospital bag checklist, birth plan, calendar and overview (H3 stage A). */
@Module({
  imports: [AuditModule, AuthenticationModule, GovernanceModule, IdempotencyModule],
  controllers: [AppointmentsController, PregnancyToolsController],
  providers: [AppointmentsService, MovementSessionsService, ContractionsService, PlanItemsService, PregnancyOverviewService],
  exports: [AppointmentsService, MovementSessionsService, ContractionsService, PlanItemsService],
})
export class PregnancyToolsModule {}
