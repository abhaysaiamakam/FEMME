import { Global, Module } from '@nestjs/common';

import { ConfigModule } from '@nestjs/config';

import { AuditModule } from '../audit/audit.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { HelpResourcesStaffController } from './help-resources-staff.controller.js';
import { HelpResourcesService } from './help-resources.service.js';
import { SafetyController } from './safety.controller.js';
import { SafetyInterceptor } from './safety.interceptor.js';
import { SafetyService } from './safety.service.js';

/** M3.4. Global, so that each record module's route can be checked without importing governance itself. */
@Global()
@Module({
  imports: [GovernanceModule, ConfigModule, StaffModule, AuditModule],
  controllers: [SafetyController, HelpResourcesStaffController],
  providers: [SafetyService, SafetyInterceptor, HelpResourcesService],
  exports: [SafetyService, SafetyInterceptor, HelpResourcesService],
})
export class SafetyModule {}
