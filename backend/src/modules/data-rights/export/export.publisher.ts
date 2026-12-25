import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { OutboxPublisherRegistry, type OutboxDelivery } from '../../outbox/outbox-publisher.registry.js';
import { EXPORT_ATTEMPTS, EXPORT_JOB, EXPORT_QUEUE, EXPORT_REQUESTED_EVENT } from './export.constants.js';

/** Delivers `export.requested` to the export queue; the job carries one id and nothing else (DAT-025). */
@Injectable()
export class ExportPublisher implements OnModuleInit {
  constructor(
    private readonly publishers: OutboxPublisherRegistry,
    @InjectQueue(EXPORT_QUEUE) private readonly queue: Queue,
  ) {}

  onModuleInit(): void {
    this.publishers.register(EXPORT_REQUESTED_EVENT, (event) => this.publish(event));
  }

  async publish(event: OutboxDelivery): Promise<void> {
    const { exportId } = event.payload;
    if (typeof exportId !== 'string') throw new TypeError('An export request names its export');
    await this.queue.add(EXPORT_JOB, { exportId }, { jobId: `export-${exportId}`, attempts: EXPORT_ATTEMPTS, backoff: { type: 'exponential', delay: 3_000 }, removeOnComplete: 100, removeOnFail: 500 });
  }
}
