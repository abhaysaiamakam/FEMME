import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { AiRetentionService } from './ai-retention.service.js';

export const AI_RETENTION_QUEUE = 'ai-retention';
const PURGE_JOB = 'purge';
/** Hourly, one scheduled job with a fixed id however many processes run (as the data-rights purge, D13). */
const EVERY_MS = 60 * 60_000;

@Processor(AI_RETENTION_QUEUE, { concurrency: 1 })
export class AiRetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly retention: AiRetentionService,
    @InjectQueue(AI_RETENTION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(PURGE_JOB, { every: EVERY_MS }, { name: PURGE_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<{ removed: number }> {
    return { removed: await this.retention.purgeExpired() };
  }
}
