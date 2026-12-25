import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';

import { ExportBuilderService, ExportFailure } from './export-builder.service.js';
import { EXPORT_ATTEMPTS, EXPORT_QUEUE } from './export.constants.js';

/** One export at a time: each reads one database snapshot and writes one file. */
@Processor(EXPORT_QUEUE, { concurrency: 1 })
export class ExportProcessor extends WorkerHost {
  private readonly logger = new Logger(ExportProcessor.name);

  constructor(private readonly builder: ExportBuilderService) {
    super();
  }

  async process(job: Job<{ exportId?: unknown }>): Promise<{ status: string }> {
    const exportId = job.data?.exportId;
    if (typeof exportId !== 'string') throw new UnrecoverableError('INVALID_EXPORT_JOB');
    try {
      return { status: await this.builder.build(exportId) };
    } catch (error) {
      // A document that is missing or changed will not be fixed by trying again.
      const code = error instanceof ExportFailure ? error.code : 'EXPORT_BUILD_FAILED';
      const final = error instanceof ExportFailure || job.attemptsMade + 1 >= (job.opts.attempts ?? EXPORT_ATTEMPTS);
      // Names only: an error from the database could carry a value.
      this.logger.warn({ msg: 'export failed', exportId, code, error: error instanceof Error ? error.name : 'unknown', final });
      if (!final) throw error;
      await this.builder.fail(exportId, code);
      throw new UnrecoverableError(code);
    }
  }
}
