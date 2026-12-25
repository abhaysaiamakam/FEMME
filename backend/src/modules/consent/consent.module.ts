
import { Module } from '@nestjs/common';

import { AuthenticationModule } from '../authentication/authentication.module.js';
import { AuditModule } from '../audit/audit.module.js';

import { ConsentController } from './consent.controller.js';
import { ConsentService } from './consent.service.js';
import { ConsentPolicyLifecycleService } from './consent-policy-lifecycle.service.js';
import { ConsentCentreService } from './consent-centre.service.js';
import { ConsentPolicyAdministrationService } from './consent-policy-administration.service.js';

@Module({
  imports: [
    AuthenticationModule,
    AuditModule,
  ],
  controllers: [
    ConsentController,
  ],
  providers: [
    ConsentService,
    ConsentPolicyLifecycleService,
    ConsentCentreService,
    ConsentPolicyAdministrationService,
  ],
  exports: [
    ConsentPolicyAdministrationService,
    ConsentService,
    ConsentPolicyLifecycleService,
  ],
})
export class ConsentModule {}
