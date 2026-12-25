import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { DocumentExtractionProcessor } from './document-extraction.processor.js';
import { DOCUMENT_PROCESSING_QUEUE } from './document-processing.constants.js';

/**
 * Health probes owned by the document-processing module, which owns the
 * only BullMQ (Redis) connection in the application. Each probe resolves
 * when healthy and throws otherwise. Callers must apply a timeout: while
 * Redis is offline, the connection queues commands instead of failing fast.
 */
@Injectable()
export class DocumentProcessingHealth {
  constructor(
    @InjectQueue(DOCUMENT_PROCESSING_QUEUE)
    private readonly queue: Queue,
    private readonly processor: DocumentExtractionProcessor,
  ) {}

  /** Redis reachable: a real round trip through the queue's datastore. */
  async checkRedis(): Promise<void> {
    await this.queue.getJobCounts('waiting');
  }

  /** The BullMQ worker for document extraction is running and not closing. */
  async checkWorker(): Promise<void> {
    let running = false;

    try {
      const worker = this.processor.worker;
      running = worker.isRunning() && worker.closing === undefined;
    } catch {
      // WorkerHost throws when the worker has not been initialised.
      running = false;
    }

    if (!running) {
      throw new Error('QUEUE_WORKER_NOT_RUNNING');
    }
  }
}
