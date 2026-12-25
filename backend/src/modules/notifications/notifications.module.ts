import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { EmailModule } from '../email/email.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { NotificationContentRegistry } from './notification-content.registry.js';
import { NotificationRequestsPublisher } from './notification-requests.publisher.js';
import { NOTIFICATION_QUEUE, NotificationDispatchProcessor } from './notification-dispatch.processor.js';
import { NotificationDispatchService } from './notification-dispatch.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/** M8.1: notification records, scheduling and her controls. Producers import this module and call `plan`. */
@Module({
  imports: [AuditModule, EmailModule, OutboxModule, BullModule.registerQueue({ name: NOTIFICATION_QUEUE })],
  controllers: [NotificationsController],
  providers: [NotificationContentRegistry, NotificationsService, NotificationRequestsPublisher, NotificationDispatchService, NotificationDispatchProcessor],
  exports: [NotificationsService, NotificationContentRegistry],
})
export class NotificationsModule {}
