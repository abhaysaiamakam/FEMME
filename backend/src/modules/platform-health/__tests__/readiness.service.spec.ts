import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../../../observability/json-logger.js';
import {
  ReadinessService,
  resolveHealthTimeoutMs,
} from '../readiness.service.js';

describe('ReadinessService', () => {
  let prisma: { $queryRaw: ReturnType<typeof vi.fn> };
  let queueHealth: { checkRedis: ReturnType<typeof vi.fn>; checkWorker: ReturnType<typeof vi.fn> };
  let intelligence: { check: ReturnType<typeof vi.fn> };
  let storage: { check: ReturnType<typeof vi.fn> };
  let service: ReadinessService;
  let logLines: string[];

  beforeEach(() => {
    prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    queueHealth = {
      checkRedis: vi.fn().mockResolvedValue(undefined),
      checkWorker: vi.fn().mockResolvedValue(undefined),
    };
    intelligence = { check: vi.fn().mockResolvedValue(undefined) };
    storage = { check: vi.fn().mockResolvedValue(undefined) };
    service = new ReadinessService(
      prisma as never,
      queueHealth as never,
      intelligence as never,
      storage as never,
    );

    logLines = [];
    Logger.overrideLogger(new JsonLogger({ level: 'verbose', write: (line) => logLines.push(line) }));
    process.env.HEALTH_CHECK_TIMEOUT_MS = '200';
  });

  afterEach(() => {
    Logger.overrideLogger(true);
    delete process.env.HEALTH_CHECK_TIMEOUT_MS;
  });

  it('reports ok when every dependency is up', async () => {
    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up', queue: 'up', storage: 'up', intelligence: 'up' },
    });
  });

  it('reports degraded (still ready) when only the intelligence service is down', async () => {
    intelligence.check.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:8010'));

    await expect(service.check()).resolves.toEqual({
      status: 'degraded',
      checks: { database: 'up', redis: 'up', queue: 'up', storage: 'up', intelligence: 'down' },
    });
  });

  it.each([
    ['database', () => prisma.$queryRaw.mockRejectedValue(new Error('Connection terminated'))],
    ['redis', () => queueHealth.checkRedis.mockRejectedValue(new Error('ECONNREFUSED'))],
    ['queue', () => queueHealth.checkWorker.mockRejectedValue(new Error('QUEUE_WORKER_NOT_RUNNING'))],
    ['storage', () => storage.check.mockRejectedValue(new Error('PRIVATE_STORAGE_NOT_WRITABLE'))],
  ] as const)('is unavailable when required dependency %s is down', async (name, breakIt) => {
    breakIt();

    const report = await service.check();

    expect(report.status).toBe('unavailable');
    expect(report.checks[name]).toBe('down');
  });

  it('treats a hanging dependency as down after the timeout', async () => {
    queueHealth.checkRedis.mockReturnValue(new Promise(() => {}));
    let aborted = false;
    intelligence.check.mockImplementation(
      (signal: AbortSignal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('aborted'));
          });
        }),
    );

    const started = Date.now();
    const report = await service.check();

    expect(Date.now() - started).toBeLessThan(1_500);
    expect(report).toEqual({
      status: 'unavailable',
      checks: { database: 'up', redis: 'down', queue: 'up', storage: 'up', intelligence: 'down' },
    });
    expect(aborted).toBe(true);
  });

  it('exposes no error details in the report', async () => {
    prisma.$queryRaw.mockRejectedValue(
      new Error('password authentication failed for postgresql://femme_app:pw-synthetic@db/femme'),
    );

    const report = await service.check();

    expect(JSON.stringify(report)).not.toMatch(/password|pw-synthetic|postgresql|femme_app/);
  });

  it('logs state transitions once, redacted, not on every probe', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('auth failed password=pw-synthetic'));

    await service.check();
    await service.check();
    prisma.$queryRaw.mockResolvedValue([]);
    await service.check();
    await service.check();

    const messages = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(messages.map((m) => m.msg)).toEqual(['dependency unavailable', 'dependency recovered']);
    expect(messages[0]).toMatchObject({ dependency: 'database', required: true });
    expect(logLines.join('\n')).not.toContain('pw-synthetic');
  });
});

describe('resolveHealthTimeoutMs', () => {
  it.each([
    [undefined, 2_000],
    ['500', 500],
    ['50', 2_000],
    ['60000', 2_000],
    ['abc', 2_000],
  ])('%s → %s', (raw, expected) => {
    expect(resolveHealthTimeoutMs(raw)).toBe(expected);
  });
});
