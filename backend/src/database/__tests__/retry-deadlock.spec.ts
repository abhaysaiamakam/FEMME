import { describe, expect, it, vi } from 'vitest';

import { retryDeadlock } from '../retry-deadlock.js';

const failing = (sqlState: string) => Object.assign(new Error('refused'), { code: 'P2034', meta: { driverAdapterError: { cause: { originalCode: sqlState } } } });
const noWait = () => Promise.resolve();

describe('retryDeadlock', () => {
  it('runs again after a deadlock and gives the answer', async () => {
    const run = vi.fn().mockRejectedValueOnce(failing('40P01')).mockResolvedValue('done');
    await expect(retryDeadlock(run, noWait)).resolves.toBe('done');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('gives up after the third deadlock', async () => {
    const run = vi.fn().mockRejectedValue(failing('40P01'));
    await expect(retryDeadlock(run, noWait)).rejects.toThrow('refused');
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('passes on any other error at once', async () => {
    for (const error of [failing('40001'), failing('23505'), new Error('Symptom entry not found')]) {
      const run = vi.fn().mockRejectedValue(error);
      await expect(retryDeadlock(run, noWait)).rejects.toBe(error);
      expect(run).toHaveBeenCalledTimes(1);
    }
  });
});
