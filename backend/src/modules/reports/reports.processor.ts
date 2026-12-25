import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

import { REPORT_QUEUE, ReportsService } from './reports.service.js';

/** Renders approved reports in the background (M9.3 R4) and, hourly, lets drafts past their time lose their content. Off under test unless asked for. */
@Processor(REPORT_QUEUE, { concurrency: 2 })
export class ReportsProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReportsProcessor.name);

  constructor(
    private readonly reports: ReportsService,
    @InjectQueue(REPORT_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test' && process.env.FEMME_REPORTS_SCHEDULER !== 'on') return;
    await this.queue.upsertJobScheduler('expire', { every: 3_600_000 }, { name: 'expire', opts: { removeOnComplete: 5, removeOnFail: 20 } });
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === 'render') return this.reports.render((job.data as { draftId: string }).draftId);
    if (job.name === 'expire') {
      const expired = await this.reports.expireDrafts();
      this.logger.log({ msg: 'report drafts expired', expired });
      return expired;
    }
    return null;
  }
}
