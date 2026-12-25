import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { OutboxPublisherRegistry, type OutboxDelivery } from '../outbox/outbox-publisher.registry.js';
import {
  ANALYSIS_RECALCULATION_JOB,
  ANALYSIS_RECALCULATION_QUEUE,
  ANALYSIS_REQUESTED_EVENT,
  ANALYSIS_REQUEST_JOB,
  FINDING_STALE_EVENT,
  ID_PATTERN,
  KEY_PATTERN,
} from './findings.constants.js';

/**
 * Delivers `finding.stale` events to the recalculation queue. The job ID is derived from the finding, so
 * a redelivered event never queues a second job; retries back off and the queue keeps failed jobs for inspection.
 */
@Injectable()
export class RecalculationPublisher implements OnModuleInit {
  constructor(
    private readonly publishers: OutboxPublisherRegistry,
    @InjectQueue(ANALYSIS_RECALCULATION_QUEUE) private readonly queue: Queue,
  ) {}

  onModuleInit(): void {
    this.publishers.register(FINDING_STALE_EVENT, (event) => this.publish(event));
    this.publishers.register(ANALYSIS_REQUESTED_EVENT, (event) => this.publishRequest(event));
  }

  async publish(event: OutboxDelivery): Promise<void> {
    const findingId = event.payload.findingId;
    if (typeof findingId !== 'string') throw new TypeError('A stale-finding event names its finding');
    await this.queue.add(
      ANALYSIS_RECALCULATION_JOB,
      { findingId },
      {
        jobId: `recalculate-${findingId}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 3_000 },
        removeOnComplete: 1_000,
        removeOnFail: 5_000,
      },
    );
  }

  /** One computation job per owner, analysis and minute (the event's dedupe key), never two for one request. */
  async publishRequest(event: OutboxDelivery): Promise<void> {
    const { userId, analysisKey, generation } = event.payload;
    if (typeof userId !== 'string' || !ID_PATTERN.test(userId) || typeof analysisKey !== 'string' || !KEY_PATTERN.test(analysisKey)) {
      throw new TypeError('An analysis request names its owner and its analysis');
    }
    await this.queue.add(
      ANALYSIS_REQUEST_JOB,
      { userId, analysisKey, ...(typeof generation === 'string' ? { generation } : {}) },
      {
        jobId: `compute-${event.dedupeKey.replace(/[^A-Za-z0-9_-]/g, '-')}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 3_000 },
        removeOnComplete: 1_000,
        removeOnFail: 5_000,
      },
    );
  }
}
