import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { GovernanceReportsService } from './governance-reports.service.js';

export const GOVERNANCE_REMINDER_QUEUE = 'governance-reminders';
const REMIND_JOB = 'remind';
const EVERY_MS = 24 * 60 * 60_000;

/** D12: one daily job with a fixed id, however many processes run; the service sends at most once a week. */
@Processor(GOVERNANCE_REMINDER_QUEUE, { concurrency: 1 })
export class GovernanceReminderProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(GovernanceReminderProcessor.name);

  constructor(
    private readonly reports: GovernanceReportsService,
    @InjectQueue(GOVERNANCE_REMINDER_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(REMIND_JOB, { every: EVERY_MS }, { name: REMIND_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    this.logger.log({ msg: 'governance reminder run', result: await this.reports.remind() });
  }
}
