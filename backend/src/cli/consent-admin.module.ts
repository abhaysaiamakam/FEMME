import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from '../database/prisma/prisma.module.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ConsentPolicyAdministrationService } from '../modules/consent/consent-policy-administration.service.js';
import { ConsentPolicyLifecycleService } from '../modules/consent/consent-policy-lifecycle.service.js';

/**
 * Minimal context for the consent-administration CLI: database, audit and
 * policy services only (no HTTP server, queues or workers).
 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
  providers: [AuditService, ConsentPolicyLifecycleService, ConsentPolicyAdministrationService],
})
export class ConsentAdminModule {}
