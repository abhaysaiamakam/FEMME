import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { CrossConditionModule } from '../cross-condition/cross-condition.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { LoggingRemindersController } from './logging-reminders.controller.js';
import { LOGGING_REMINDER_QUEUE, LoggingRemindersProcessor } from './logging-reminders.processor.js';
import { LoggingRemindersService } from './logging-reminders.service.js';

/** M11.5 stage B2: opt-in reminders to log what a finding still needs. */
@Module({
  imports: [AuditModule, CrossConditionModule, FindingsModule, NotificationsModule, BullModule.registerQueue({ name: LOGGING_REMINDER_QUEUE })],
  controllers: [LoggingRemindersController],
  providers: [LoggingRemindersService, LoggingRemindersProcessor],
})
export class LoggingRemindersModule {}
