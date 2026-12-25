import { inspect } from 'node:util';

// Before any registerQueue, as in app.module.ts.
import { MonitoredQueue, MonitoredWorker } from '../src/observability/monitored-bull.js';

import { BullModule, getQueueToken, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRedisConnectionOptions } from '../src/modules/document-processing/document-processing.constants.js';
import { JsonLogger } from '../src/observability/json-logger.js';
import { RedisThrottlerStorage } from '../src/security/redis-throttler.storage.js';

// Synthetic. The server refuses it; nothing about the server changes.
const WRONG_PASSWORD = 'wrong-password-td108';
const QUEUE = 'td108-wrong-password';

// Not run: only its connections are under test, and a running worker on an ended client loops without yielding.
@Processor(QUEUE, { autorun: false })
class IdleProcessor extends WorkerHost {
  async process(): Promise<void> {}
}

describe('a refused Redis password is never written out (TD-108)', () => {
  let output: string[];

  beforeEach(() => {
    output = [];
    Logger.overrideLogger(new JsonLogger({ level: 'verbose', write: (line) => output.push(line) }));

    for (const method of ['error', 'warn', 'log'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(inspect(args, { depth: 10 })));
    }

    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => (output.push(String(chunk)), true));
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Logger.overrideLogger(true);
  });

  it('by a queue or its worker, from the first connection', async () => {
    // The application retries for ever. Here the clients give up when told to, so that they can be closed.
    let giveUp = false;
    const connection = { ...getRedisConnectionOptions(), password: WRONG_PASSWORD, retryStrategy: () => (giveUp ? null : 100) };

    @Module({
      imports: [BullModule.forRoot({ connection }), BullModule.registerQueue({ name: QUEUE })],
      providers: [IdleProcessor],
    })
    class WrongPasswordModule {}

    const moduleRef = await Test.createTestingModule({ imports: [WrongPasswordModule] }).compile();
    moduleRef.useLogger(new JsonLogger({ level: 'verbose', write: (line) => output.push(line) }));
    await moduleRef.init();

    const queue = moduleRef.get<Queue>(getQueueToken(QUEUE));
    const { worker } = moduleRef.get(IdleProcessor);
    const rejection = queue.waitUntilReady().then(
      () => 'connected',
      (error: unknown) => inspect(error, { depth: 10 }),
    );

    try {
      expect(queue).toBeInstanceOf(MonitoredQueue);
      expect(worker).toBeInstanceOf(MonitoredWorker);

      await vi.waitFor(
        () => {
          const text = output.join('\n');
          expect(text).toContain('"component":"queue"');
          expect(text).toContain('"component":"worker"');
          expect(text).toContain('WRONGPASS');
        },
        { timeout: 10_000, interval: 100 },
      );

      // What a caller waiting for the connection receives once the client stops retrying.
      giveUp = true;
      const refused = await rejection;
      expect(refused).toContain('WRONGPASS');
      expect(refused).not.toContain(WRONG_PASSWORD);
    } finally {
      giveUp = true;
      // Closing a client that never connected rejects; there is nothing to release.
      await worker.close(true).catch(() => undefined);
      await moduleRef.close().catch(() => undefined);
    }

    expect(output.join('\n')).not.toContain(WRONG_PASSWORD);
  });

  it('by the rate limiter', async () => {
    const storage = await RedisThrottlerStorage.create({ ...getRedisConnectionOptions(), password: WRONG_PASSWORD }, 'td108:', 1_000);

    try {
      await storage.increment('key', 1_000, 1, 1_000, 'default');
    } finally {
      await storage.onModuleDestroy();
    }

    expect(output.join('\n')).toContain('rate-limit storage');
    expect(output.join('\n')).not.toContain(WRONG_PASSWORD);
  });
});
