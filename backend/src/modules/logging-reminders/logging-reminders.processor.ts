import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { LoggingRemindersService } from './logging-reminders.service.js';

export const LOGGING_REMINDER_QUEUE = 'logging-reminders';
const JOB = 'send';
const EVERY_MS = 900_000;

/** One scheduled pass with a fixed id, however many processes run. */
@Processor(LOGGING_REMINDER_QUEUE, { concurrency: 1 })
export class LoggingRemindersProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly reminders: LoggingRemindersService,
    @InjectQueue(LOGGING_REMINDER_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(JOB, { every: EVERY_MS }, { name: JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    await this.reminders.sendDue();
  }
}
