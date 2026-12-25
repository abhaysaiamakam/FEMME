import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { EvaluationService } from './evaluation.service.js';
import { OutcomesService } from './outcomes.service.js';
import { PersonalisationService } from './personalisation.service.js';

export const PERSONALISATION_QUEUE = 'personalisation-reevaluation';
const JOB = 'daily';
const EVERY_MS = 86_400_000;

/**
 * Personalisation is continuous, not only at onboarding (M14.2 D10; PAH-014): one scheduled pass a day with a fixed id, however many
 * processes run. It refreshes suggestions and, only for women who chose automatic adaptation, applies at most one change each.
 */
@Processor(PERSONALISATION_QUEUE, { concurrency: 1 })
export class PersonalisationProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(PersonalisationProcessor.name);

  constructor(
    private readonly service: PersonalisationService,
    private readonly outcomes: OutcomesService,
    private readonly evaluation: EvaluationService,
    @InjectQueue(PERSONALISATION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(JOB, { every: EVERY_MS }, { name: JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(): Promise<void> {
    const result = await this.service.reevaluateAll();
    // M14.3: settle what became of earlier changes, then store today's aggregates; either failing never undoes the pass above
    const settled = await this.outcomes.settle().catch(() => ({ settled: -1 }));
    const snapshot = await this.evaluation.snapshot().catch(() => ({ rows: -1 }));
    // numbers only
    this.logger.log({ msg: 'personalisation pass', ...result, settled: settled.settled, snapshotRows: snapshot.rows });
  }
}
