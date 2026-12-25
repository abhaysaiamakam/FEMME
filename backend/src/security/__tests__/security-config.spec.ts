import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JsonLogger } from '../../observability/json-logger.js';
import { resolveCorsOrigins, resolveTrustProxy } from '../http-security.js';
import { accountTracker, loadRateLimitConfig } from '../rate-limit.policies.js';
import { RedisThrottlerStorage } from '../redis-throttler.storage.js';

describe('loadRateLimitConfig', () => {
  it('uses safe defaults', () => {
    const config = loadRateLimitConfig({});

    expect(config.enabled).toBe(true);
    expect(config.keyPrefix).toBe('femme:rl:');
    expect(config.global).toEqual({ limit: 300, ttlMs: 60_000 });
    expect(config.ip.login).toEqual({ limit: 20, ttlMs: 900_000, blockMs: 900_000 });
    expect(config.account.login).toEqual({ limit: 10, ttlMs: 900_000, blockMs: 900_000 });
    expect(config.account.register).toBeUndefined();
  });

  it('applies environment overrides and the kill switch', () => {
    const config = loadRateLimitConfig({
      RATE_LIMIT_ENABLED: 'false',
      RATE_LIMIT_ACCOUNT_LOGIN_LIMIT: '5',
      RATE_LIMIT_IP_REGISTER_TTL_MS: '120000',
    });

    expect(config.enabled).toBe(false);
    expect(config.account.login?.limit).toBe(5);
    expect(config.ip.register.ttlMs).toBe(120_000);
  });

  it.each([
    ['RATE_LIMIT_GLOBAL_LIMIT', '0'],
    ['RATE_LIMIT_GLOBAL_LIMIT', 'abc'],
    ['RATE_LIMIT_IP_LOGIN_TTL_MS', '10'],
  ])('rejects invalid %s=%s at startup', (key, value) => {
    expect(() => loadRateLimitConfig({ [key]: value })).toThrow(key);
  });
});

describe('accountTracker', () => {
  it('hashes the normalised email so raw addresses never reach Redis keys', () => {
    const tracker = accountTracker({ body: { email: '  Jane.Doe@Example.com ' }, ip: '10.0.0.1' });

    expect(tracker).toBe(accountTracker({ body: { email: 'jane.doe@example.com' } }));
    expect(tracker).toMatch(/^acct:[0-9a-f]{64}$/);
    expect(tracker).not.toContain('jane');
  });

  it('falls back to the client IP when there is no usable email', () => {
    expect(accountTracker({ body: {}, ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
    expect(accountTracker({ body: { email: 42 }, ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
  });
});

describe('RedisThrottlerStorage', () => {
  afterEach(() => {
    Logger.overrideLogger(true);
  });

  it('maps the Lua result to a throttler record in seconds', async () => {
    const redis = { eval: vi.fn().mockResolvedValue([4, 45_100, 1, 59_001]), quit: vi.fn() };
    const storage = new RedisThrottlerStorage(redis as never, 'p:');

    await expect(storage.increment('key', 60_000, 3, 60_000, 'account')).resolves.toEqual({
      totalHits: 4,
      timeToExpire: 46,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
    expect(redis.eval.mock.calls[0].slice(1, 4)).toEqual([2, 'p:account:key:hits', 'p:account:key:block']);
  });

  it('fails open on Redis errors and logs at most once per window without secrets', async () => {
    const lines: string[] = [];
    Logger.overrideLogger(new JsonLogger({ level: 'verbose', write: (line) => lines.push(line) }));
    const redis = {
      eval: vi.fn().mockRejectedValue(new Error('NOAUTH redis://default:pw-synthetic@127.0.0.1:6380')),
      quit: vi.fn(),
    };
    const storage = new RedisThrottlerStorage(redis as never, 'p:');

    for (let index = 0; index < 5; index += 1) {
      await expect(storage.increment('k', 1_000, 1, 1_000, 'default')).resolves.toMatchObject({
        isBlocked: false,
        totalHits: 0,
      });
    }

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('pw-synthetic');
  });

  it('starts (fail-open) when Redis is unreachable at boot instead of hanging', async () => {
    Logger.overrideLogger(new JsonLogger({ level: 'error', write: () => undefined }));
    const started = Date.now();

    const storage = await RedisThrottlerStorage.create({ host: '127.0.0.1', port: 1 }, 'p:', 1_000);

    expect(Date.now() - started).toBeLessThan(3_000);
    await expect(storage.increment('k', 1_000, 1, 1_000, 'default')).resolves.toMatchObject({ isBlocked: false });
    await storage.onModuleDestroy();
  });
});

describe('resolveCorsOrigins', () => {
  it('parses an explicit allow-list into exact origins', () => {
    expect(
      resolveCorsOrigins({
        CORS_ALLOWED_ORIGINS: 'https://app.femme.example, https://app.femme.example/ ,http://localhost:3000',
      }),
    ).toEqual(['https://app.femme.example', 'http://localhost:3000']);
  });

  it('allows nothing in production when unset', () => {
    expect(resolveCorsOrigins({ NODE_ENV: 'production', APP_BASE_URL: 'https://app.femme.example' })).toEqual([]);
  });

  it('defaults to the APP_BASE_URL origin outside production', () => {
    expect(resolveCorsOrigins({ APP_BASE_URL: 'http://localhost:3000/verify' })).toEqual(['http://localhost:3000']);
    expect(resolveCorsOrigins({ APP_BASE_URL: 'http://localhost:3000' })).toEqual(['http://localhost:3000']);
  });

  it.each(['*', 'https://*.femme.example', 'https://app.femme.example/path', 'ftp://files.example', 'https://u:p@app.example', 'not a url'])(
    'rejects unsafe origin %s at startup',
    (origin) => {
      expect(() => resolveCorsOrigins({ CORS_ALLOWED_ORIGINS: origin })).toThrow();
    },
  );
});

describe('resolveTrustProxy', () => {
  it.each([
    [undefined, false],
    ['false', false],
    ['true', true],
    ['2', 2],
  ])('%s → %s', (raw, expected) => {
    expect(resolveTrustProxy(raw === undefined ? {} : { TRUST_PROXY: raw })).toBe(expected);
  });

  it('rejects invalid values', () => {
    expect(() => resolveTrustProxy({ TRUST_PROXY: 'everything' })).toThrow('TRUST_PROXY');
  });
});
