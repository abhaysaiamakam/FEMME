import { EventEmitter } from 'node:events';

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../../../observability/json-logger.js';
import {
  QUEUE_ERROR_LOG_WINDOW_MS,
  QueueConnectionMonitor,
} from '../queue-connection-monitor.js';

describe('QueueConnectionMonitor', () => {
  let queue: EventEmitter;
  let worker: EventEmitter;
  let lines: Array<Record<string, unknown>>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T12:00:00.000Z'));
    queue = new EventEmitter();
    worker = new EventEmitter();
    lines = [];
    Logger.overrideLogger(
      new JsonLogger({ level: 'verbose', write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) }),
    );
    new QueueConnectionMonitor(queue as never, { worker } as never).onApplicationBootstrap();
  });

  afterEach(() => {
    Logger.overrideLogger(true);
    vi.useRealTimers();
  });

  it('attaches error listeners so BullMQ never falls back to console.error', () => {
    expect(queue.listenerCount('error')).toBe(1);
    expect(worker.listenerCount('error')).toBe(1);
    // Emitting 'error' with a listener attached must not throw.
    expect(() => queue.emit('error', new Error('connect ECONNREFUSED 127.0.0.1:6380'))).not.toThrow();
  });

  it('logs structured, redacted records and throttles repeats per component', () => {
    const error = new Error('connect ECONNREFUSED redis://default:pw-synthetic@127.0.0.1:6380');

    for (let index = 0; index < 50; index += 1) {
      queue.emit('error', error);
    }
    worker.emit('error', error);

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ level: 'warn', msg: 'queue connection error', component: 'queue' });
    expect(lines[1]).toMatchObject({ component: 'worker' });
    expect(JSON.stringify(lines)).not.toContain('pw-synthetic');

    vi.advanceTimersByTime(QUEUE_ERROR_LOG_WINDOW_MS + 1);
    queue.emit('error', error);

    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatchObject({ component: 'queue', suppressedSinceLastLog: 49 });
  });

  it('tolerates an uninitialised worker', () => {
    const processor = {
      get worker(): never {
        throw new Error('"Worker" has not yet been initialized');
      },
    };

    expect(() =>
      new QueueConnectionMonitor(new EventEmitter() as never, processor as never).onApplicationBootstrap(),
    ).not.toThrow();
  });
});
