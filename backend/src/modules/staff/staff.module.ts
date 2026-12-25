import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { AuthenticationModule } from '../authentication/authentication.module.js';
import { ConsentModule } from '../consent/consent.module.js';
import { EmailModule } from '../email/email.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AccessReviewService } from './access-review.service.js';
import { AccountSupportService } from './account-support.service.js';
import { AuditSearchService } from './audit-search.service.js';
import { StaffAccessGrantService } from './staff-access-grant.service.js';
import { StaffAdminService } from './staff-admin.service.js';
import { StaffAuthGuard, StaffPermissionGuard } from './staff-auth.guard.js';
import { StaffAuthService } from './staff-auth.service.js';
import { StaffTokenService } from './staff-token.service.js';
import {
  AccessReviewController,
  AccountSupportController,
  AuditSearchController,
  StaffAccessGrantController,
  StaffAdminController,
  StaffAuthController,
  StaffConsentPolicyController,
} from './staff.controllers.js';

/**
 * Staff identity, administration, support tools, audit review, break-glass
 * grants and access reviews (M1.4). No route in this module reads health
 * records (ADR-038, D3).
 */
@Module({
  imports: [AuthenticationModule, AuditModule, EmailModule, ConsentModule, OutboxModule],
  controllers: [
    StaffAuthController,
    StaffAdminController,
    AccountSupportController,
    AuditSearchController,
    StaffAccessGrantController,
    AccessReviewController,
    StaffConsentPolicyController,
  ],
  providers: [
    StaffTokenService,
    StaffAuthService,
    StaffAuthGuard,
    StaffPermissionGuard,
    StaffAdminService,
    AccountSupportService,
    AuditSearchService,
    StaffAccessGrantService,
    AccessReviewService,
  ],
  exports: [StaffAuthService, StaffAdminService, StaffTokenService],
})
export class StaffModule {}
