import { describe, expect, it, vi } from 'vitest';

import { DocumentProcessingHealth } from '../document-processing.health.js';

function makeProcessor(worker: unknown) {
  return {
    get worker() {
      if (worker instanceof Error) {
        throw worker;
      }
      return worker;
    },
  };
}

describe('DocumentProcessingHealth', () => {
  it('checks Redis with a real queue round trip', async () => {
    const queue = { getJobCounts: vi.fn().mockResolvedValue({ waiting: 0 }) };
    const health = new DocumentProcessingHealth(queue as never, makeProcessor({}) as never);

    await expect(health.checkRedis()).resolves.toBeUndefined();
    expect(queue.getJobCounts).toHaveBeenCalledWith('waiting');
  });

  it('propagates Redis failures', async () => {
    const queue = { getJobCounts: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) };
    const health = new DocumentProcessingHealth(queue as never, makeProcessor({}) as never);

    await expect(health.checkRedis()).rejects.toThrow('ECONNREFUSED');
  });

  it('passes when the worker is running and not closing', async () => {
    const worker = { isRunning: () => true, closing: undefined };
    const health = new DocumentProcessingHealth({} as never, makeProcessor(worker) as never);

    await expect(health.checkWorker()).resolves.toBeUndefined();
  });

  it.each([
    ['not running', { isRunning: () => false, closing: undefined }],
    ['closing', { isRunning: () => true, closing: Promise.resolve() }],
    ['not initialised', new Error('"Worker" has not yet been initialized')],
  ])('fails when the worker is %s', async (_label, worker) => {
    const health = new DocumentProcessingHealth({} as never, makeProcessor(worker) as never);

    await expect(health.checkWorker()).rejects.toThrow('QUEUE_WORKER_NOT_RUNNING');
  });
});
