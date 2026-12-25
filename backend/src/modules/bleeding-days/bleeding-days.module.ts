import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { BleedingDaysController } from './bleeding-days.controller.js';
import { BleedingDaysService } from './bleeding-days.service.js';

@Module({
  imports: [AuthenticationModule, AccessControlModule, AuditModule],
  controllers: [BleedingDaysController],
  providers: [BleedingDaysService],
  exports: [BleedingDaysService],
})
export class BleedingDaysModule {}
