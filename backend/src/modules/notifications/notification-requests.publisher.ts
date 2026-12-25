import { Injectable, type OnModuleInit } from '@nestjs/common';

import { OutboxPublisherRegistry, type OutboxDelivery } from '../outbox/outbox-publisher.registry.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Turns the events written by producers into planned notifications (M8.1 stage C). The event is written in the same
 * transaction as what caused it, so a notice is never lost; planning refuses a duplicate, so delivery at least once is safe.
 */
const NOTICES: Record<string, { type: string; version: number }> = {
  'notification.new-device': { type: 'security.new-device', version: 1 },
  'notification.staff-access': { type: 'security.staff-access', version: 1 },
};

@Injectable()
export class NotificationRequestsPublisher implements OnModuleInit {
  constructor(
    private readonly publishers: OutboxPublisherRegistry,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    for (const event of Object.keys(NOTICES)) this.publishers.register(event, (delivery) => this.publish(delivery));
  }

  async publish(delivery: OutboxDelivery): Promise<void> {
    const notice = NOTICES[delivery.type];
    const { userId, subjectRef, occurredAt } = delivery.payload;
    if (!notice || typeof userId !== 'string' || typeof subjectRef !== 'string' || typeof occurredAt !== 'string') throw new TypeError('A notification request names who, what and when');
    // the time of the event is what her message says
    await this.notifications.plan({ userId, category: 'SECURITY', type: notice.type, templateVersion: notice.version, subjectRef }, new Date(occurredAt));
  }
}
