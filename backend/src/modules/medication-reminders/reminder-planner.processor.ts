import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { ReminderMissedService } from './reminder-missed.service.js';
import { ReminderPlannerService } from './reminder-planner.service.js';
import { ReminderSenderService } from './reminder-sender.service.js';

export const REMINDER_PLANNER_QUEUE = 'medication-reminder-planner';
const PLAN_JOB = 'plan';
const EVERY_MS = 60_000;

/** One scheduled pass with a fixed id, however many processes run. */
@Processor(REMINDER_PLANNER_QUEUE, { concurrency: 1 })
export class ReminderPlannerProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly planner: ReminderPlannerService,
    private readonly sender: ReminderSenderService,
    private readonly missed: ReminderMissedService,
    @InjectQueue(REMINDER_PLANNER_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(PLAN_JOB, { every: EVERY_MS }, { name: PLAN_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    // plan first, so that a dose only minutes away is not left to the next pass
    await this.planner.planAll();
    await this.sender.sendDue();
    await this.missed.recordDue();
  }
}
