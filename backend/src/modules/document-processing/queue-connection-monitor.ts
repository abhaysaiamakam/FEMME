import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { DocumentExtractionProcessor } from './document-extraction.processor.js';
import { DOCUMENT_PROCESSING_QUEUE } from './document-processing.constants.js';

/** At most one log record per component per window while errors repeat. */
export const QUEUE_ERROR_LOG_WINDOW_MS = 30_000;

/**
 * Routes BullMQ connection errors through the structured (redacted) logger.
 *
 * Without an `error` listener BullMQ falls back to `console.error`, which
 * bypasses JSON logging and redaction; while Redis is down it reconnects
 * continuously, so errors are also throttled per component.
 */
@Injectable()
export class QueueConnectionMonitor implements OnApplicationBootstrap {
  private readonly logger = new Logger('QueueConnection');
  private readonly windows = new Map<string, { startedAt: number; suppressed: number }>();

  constructor(
    @InjectQueue(DOCUMENT_PROCESSING_QUEUE)
    private readonly queue: Queue,
    private readonly processor: DocumentExtractionProcessor,
  ) {}

  onApplicationBootstrap(): void {
    this.queue.on('error', (error) => this.handle('queue', error));

    try {
      this.processor.worker.on('error', (error) => this.handle('worker', error));
    } catch {
      // Worker not initialised (e.g. disabled); nothing to monitor.
    }
  }

  handle(component: 'queue' | 'worker', error: unknown): void {
    const now = Date.now();
    const window = this.windows.get(component);

    if (window && now - window.startedAt < QUEUE_ERROR_LOG_WINDOW_MS) {
      window.suppressed += 1;
      return;
    }

    this.windows.set(component, { startedAt: now, suppressed: 0 });

    this.logger.warn({
      msg: 'queue connection error',
      component,
      queue: DOCUMENT_PROCESSING_QUEUE,
      suppressedSinceLastLog: window?.suppressed ?? 0,
      err: error,
    });
  }
}
