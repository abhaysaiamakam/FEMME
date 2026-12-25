import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { NotificationDispatchService } from './notification-dispatch.service.js';

export const NOTIFICATION_QUEUE = 'notification-dispatch';
const DISPATCH_JOB = 'dispatch';
const EVERY_MS = 60_000;

/** One scheduled pass with a fixed id, however many processes run. */
@Processor(NOTIFICATION_QUEUE, { concurrency: 1 })
export class NotificationDispatchProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly notifications: NotificationDispatchService,
    @InjectQueue(NOTIFICATION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(DISPATCH_JOB, { every: EVERY_MS }, { name: DISPATCH_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    await this.notifications.dispatch();
  }
}
