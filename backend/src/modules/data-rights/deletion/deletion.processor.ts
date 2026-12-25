import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { DELETION_QUEUE, SWEEP_EVERY_MS, SWEEP_JOB } from './deletion.constants.js';
import { DeletionService } from './deletion.service.js';

/** D13: one scheduled pass with a fixed id, so that only one instance runs it however many processes there are. */
@Processor(DELETION_QUEUE, { concurrency: 1 })
export class DeletionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(DeletionProcessor.name);

  constructor(
    private readonly deletions: DeletionService,
    @InjectQueue(DELETION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(SWEEP_JOB, { every: SWEEP_EVERY_MS }, { name: SWEEP_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<{ reminded: number }> {
    const result = await this.deletions.sweep();
    if (Object.keys(result.outcomes).length) this.logger.log({ msg: 'erasure pass finished', outcomes: result.outcomes });
    return { reminded: result.reminded };
  }
}
