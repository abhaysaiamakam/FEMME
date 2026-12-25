
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { ConsentModule } from '../consent/consent.module.js';

import { AccessControlService } from './access-control.service.js';
import { PermissionLifecycleService } from './permission-lifecycle.service.js';

@Module({
  imports: [
    AuditModule,
    ConsentModule,
  ],
  providers: [
    AccessControlService,
    PermissionLifecycleService,
  ],
  exports: [
    AccessControlService,
    PermissionLifecycleService,
  ],
})
export class AccessControlModule {}
