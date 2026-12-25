import { Logger, type LogLevel } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';

import { JsonLogger, resolveLogLevel } from '../json-logger.js';
import { runWithRequestContext } from '../request-context.js';

const FIXED = new Date('2026-12-04T10:00:00.000Z');

function capture(level: LogLevel = 'verbose') {
  const lines: Array<Record<string, unknown>> = [];
  const logger = new JsonLogger({
    level,
    now: () => FIXED,
    write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>),
  });

  return { logger, lines };
}

describe('JsonLogger', () => {
  afterEach(() => {
    Logger.overrideLogger(true);
  });

  it('writes one JSON object per record with standard fields', () => {
    const { logger, lines } = capture();

    logger.log('service started', 'Bootstrap');

    expect(lines).toEqual([
      {
        time: '2026-12-04T10:00:00.000Z',
        level: 'info',
        service: 'femme-backend',
        context: 'Bootstrap',
        msg: 'service started',
      },
    ]);
  });

  it('includes the current request ID from the async context', () => {
    const { logger, lines } = capture();

    runWithRequestContext({ requestId: 'req-12345678' }, () => {
      logger.warn('inside request');
    });
    logger.warn('outside request');

    expect(lines[0].requestId).toBe('req-12345678');
    expect(lines[1]).not.toHaveProperty('requestId');
  });

  it('filters records below the configured level', () => {
    const { logger, lines } = capture('warn');

    logger.debug('hidden');
    logger.log('hidden');
    logger.warn('shown');
    logger.error('shown');

    expect(lines.map((line) => line.level)).toEqual(['warn', 'error']);
  });

  it('accepts structured objects and redacts sensitive fields', () => {
    const { logger, lines } = capture();

    logger.log({
      msg: 'request completed',
      route: '/health/cycles',
      authorization: 'Bearer synthetic.jwt.value',
      cycleNotes: 'synthetic health note',
    });

    const serialised = JSON.stringify(lines[0]);
    expect(lines[0].msg).toBe('request completed');
    expect(lines[0].route).toBe('/health/cycles');
    expect(serialised).not.toContain('synthetic.jwt.value');
    expect(serialised).not.toContain('synthetic health note');
  });

  it('treats the first string argument of error() as a redacted stack trace', () => {
    const { logger, lines } = capture();

    logger.error(
      'query failed',
      'Error: password=hunter2-synthetic\n    at query (db.ts:1)',
      'PrismaService',
    );

    expect(lines[0].context).toBe('PrismaService');
    expect(String(lines[0].stack)).toContain('at query');
    expect(JSON.stringify(lines[0])).not.toContain('hunter2-synthetic');
  });

  it('redacts secrets inside the message text and Error objects', () => {
    const { logger, lines } = capture();

    logger.error(new Error('upstream rejected token=abc123-synthetic'));

    expect(JSON.stringify(lines[0])).not.toContain('abc123-synthetic');
    expect((lines[0].err as { name: string }).name).toBe('Error');
  });

  it('does not let caller fields overwrite reserved keys', () => {
    const { logger, lines } = capture();

    runWithRequestContext({ requestId: 'req-87654321' }, () => {
      logger.log({ msg: 'x', level: 'fatal', time: 'forged', requestId: 'forged-id' });
    });

    expect(lines[0].level).toBe('info');
    expect(lines[0].time).toBe('2026-12-04T10:00:00.000Z');
    expect(lines[0].requestId).toBe('req-87654321');
  });

  it('works as the backend for Nest static Logger instances', () => {
    const { logger, lines } = capture();
    Logger.overrideLogger(logger);

    new Logger('OutboxDispatcher').warn({ msg: 'retrying', attempts: 2 });

    expect(lines[0]).toMatchObject({
      level: 'warn',
      context: 'OutboxDispatcher',
      msg: 'retrying',
      attempts: 2,
    });
  });
});

describe('resolveLogLevel', () => {
  it.each([
    [{ LOG_LEVEL: 'debug' }, 'debug'],
    [{ LOG_LEVEL: 'info' }, 'log'],
    [{ LOG_LEVEL: 'nonsense', NODE_ENV: 'production' }, 'log'],
    [{ NODE_ENV: 'production' }, 'log'],
    [{ NODE_ENV: 'test' }, 'warn'],
    [{ NODE_ENV: 'development' }, 'debug'],
  ])('%o → %s', (env, expected) => {
    expect(resolveLogLevel(env as NodeJS.ProcessEnv)).toBe(expected);
  });
});
