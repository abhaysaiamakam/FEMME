import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

import { CheckInFollowUpsService } from './check-in-follow-ups.service.js';
import { CheckInInactivityService } from './check-in-inactivity.service.js';
import { CheckInPlannerService } from './check-in-planner.service.js';
import { CheckInSenderService } from './check-in-sender.service.js';

export const CHECK_IN_PLANNER_QUEUE = 'check-in-planner';
const PLAN_JOB = 'plan';
const EVERY_MS = 60_000;
/** Follow-ups and the inactivity message need no minute-by-minute pass. */
const HOURLY_JOB = 'hourly';
const HOURLY_MS = 3_600_000;

/** One scheduled pass with a fixed id, however many processes run. */
@Processor(CHECK_IN_PLANNER_QUEUE, { concurrency: 1 })
export class CheckInPlannerProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly planner: CheckInPlannerService,
    private readonly sender: CheckInSenderService,
    private readonly followUps: CheckInFollowUpsService,
    private readonly inactivity: CheckInInactivityService,
    @InjectQueue(CHECK_IN_PLANNER_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(PLAN_JOB, { every: EVERY_MS }, { name: PLAN_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler(HOURLY_JOB, { every: HOURLY_MS }, { name: HOURLY_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(job?: Job): Promise<void> {
    if (job?.name === HOURLY_JOB) {
      await this.followUps.planAll();
      await this.inactivity.nudgeAll();
      return;
    }
    // plan first, so that a check-in only minutes away is not left to the next pass
    await this.planner.planAll();
    await this.sender.sendDue();
    await this.followUps.sendDue();
  }
}
