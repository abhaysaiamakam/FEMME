import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { RetentionService } from './retention.service.js';

export const RETENTION_QUEUE = 'data-rights-retention';
const PURGE_JOB = 'purge';
/** Hourly: export files are removed within an hour of expiring (R4). */
const EVERY_MS = 60 * 60_000;

/** D13: one scheduled purge with a fixed id, however many processes run. */
@Processor(RETENTION_QUEUE, { concurrency: 1 })
export class RetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(RetentionProcessor.name);

  constructor(
    private readonly retention: RetentionService,
    @InjectQueue(RETENTION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(PURGE_JOB, { every: EVERY_MS }, { name: PURGE_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<{ failed: number }> {
    const results = await this.retention.run();
    this.logger.log({ msg: 'retention purge finished', results });
    return { failed: Object.values(results).filter((value) => value === 'FAILED').length };
  }
}
