
import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { HealthEventsController } from './health-events.controller.js';
import { HealthEventsService } from './health-events.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AccessControlModule,
    AuditModule,
  ],
  controllers: [HealthEventsController],
  providers: [HealthEventsService],
  exports: [HealthEventsService],
})
export class HealthEventsModule {}

