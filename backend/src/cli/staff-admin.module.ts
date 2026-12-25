import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from '../database/prisma/prisma.module.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { EmailService } from '../modules/email/email.service.js';
import { StaffBootstrapService } from '../modules/staff/staff-bootstrap.service.js';

/** Minimal context for the staff bootstrap CLI (database, audit, email only). */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
  providers: [AuditService, EmailService, StaffBootstrapService],
})
export class StaffAdminCliModule {}
