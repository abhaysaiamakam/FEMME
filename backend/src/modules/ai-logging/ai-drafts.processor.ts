import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { AiDraftsService } from './ai-drafts.service.js';

export const AI_DRAFT_QUEUE = 'ai-drafts';
const JOB = 'expire';
const EVERY_MS = 3_600_000;

/** Once an hour, drafts past their 24 hours stop being pending (M13.5 D15). One scheduled pass with a fixed id, however many processes run. */
@Processor(AI_DRAFT_QUEUE, { concurrency: 1 })
export class AiDraftsProcessor extends WorkerHost implements OnApplicationBootstrap {
  constructor(
    private readonly drafts: AiDraftsService,
    @InjectQueue(AI_DRAFT_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(JOB, { every: EVERY_MS }, { name: JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    await this.drafts.expireAllDue();
  }
}
