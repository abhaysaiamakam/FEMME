/**
 * Every BullMQ queue and worker listens for its own connection errors from the
 * moment it is constructed (TD-108).
 *
 * Without an `error` listener BullMQ passes the error object to `console.error`,
 * which bypasses redaction. Attaching listeners in a lifecycle hook is too late:
 * with Redis refusing the connection, start-up can stall before the hook runs.
 *
 * Import this before any module that calls `BullModule.registerQueue`, which
 * reads the classes when it is called.
 */
import { BullModule } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Queue, type QueueBase, Worker } from 'bullmq';

import { withoutCommandArguments } from './redis-errors.js';

/** At most one record per component and queue per window while errors repeat. */
const ERROR_LOG_WINDOW_MS = 30_000;

type Component = 'queue' | 'worker';

function monitor(source: QueueBase, component: Component): void {
  const logger = new Logger('QueueConnection');
  let lastLogAt = 0;
  let suppressed = 0;

  source.on('error', (error: Error) => {
    // Registered first, so it also cleans the error for every later listener.
    withoutCommandArguments(error);

    // A more specific listener (QueueConnectionMonitor) does the reporting.
    if (source.listenerCount('error') > 1) return;

    const now = Date.now();

    if (now - lastLogAt < ERROR_LOG_WINDOW_MS) {
      suppressed += 1;
      return;
    }

    logger.warn({ msg: 'queue connection error', component, queue: source.name, suppressedSinceLastLog: suppressed, err: error });
    lastLogAt = now;
    suppressed = 0;
  });
}

export class MonitoredQueue extends Queue {
  constructor(...args: ConstructorParameters<typeof Queue>) {
    super(...args);
    monitor(this, 'queue');
  }
}

export class MonitoredWorker extends Worker {
  constructor(...args: ConstructorParameters<typeof Worker>) {
    super(...args);
    monitor(this, 'worker');
  }
}

BullModule.queueClass = MonitoredQueue;
BullModule.workerClass = MonitoredWorker;
