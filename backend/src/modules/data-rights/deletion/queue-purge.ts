import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

import { DOCUMENT_PROCESSING_QUEUE } from '../../document-processing/document-processing.constants.js';
import { ANALYSIS_RECALCULATION_QUEUE } from '../../findings/findings.constants.js';
import { EXPORT_QUEUE } from '../export/export.constants.js';
import { PurgeHookRegistry, type PurgeContext } from './purge-hooks.js';

const STATES = ['waiting', 'delayed', 'prioritized', 'completed', 'failed'] as const;
const PAGE = 500;

/** Removes queued, finished and failed jobs that name her or a row of hers. An active job finds nothing and ends. */
@Injectable()
export class QueuePurge implements OnModuleInit {
  constructor(
    private readonly hooks: PurgeHookRegistry,
    @InjectQueue(DOCUMENT_PROCESSING_QUEUE) private readonly documents: Queue,
    @InjectQueue(ANALYSIS_RECALCULATION_QUEUE) private readonly analyses: Queue,
    @InjectQueue(EXPORT_QUEUE) private readonly exports: Queue,
  ) {}

  onModuleInit(): void {
    this.hooks.register({ name: 'queued-jobs', purge: (context) => this.purge(context) });
  }

  private async purge(context: PurgeContext): Promise<void> {
    const mentions = (job: Job) => {
      const data = (job.data ?? {}) as Record<string, unknown>;
      return (
        data.userId === context.userId ||
        context.findingIds.has(data.findingId as string) ||
        context.exportIds.has(data.exportId as string) ||
        context.extractionIds.has(data.extractionId as string)
      );
    };
    for (const queue of [this.documents, this.analyses, this.exports]) {
      const found: Job[] = [];
      for (let start = 0; ; start += PAGE) {
        const jobs = await queue.getJobs([...STATES], start, start + PAGE - 1);
        found.push(...jobs.filter((job) => job && mentions(job)));
        if (jobs.length < PAGE) break;
      }
      for (const job of found) await job.remove().catch(() => undefined);
    }
  }
}
