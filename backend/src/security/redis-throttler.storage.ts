import { Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis, type RedisOptions } from 'ioredis';

import { withoutCommandArguments } from '../observability/redis-errors.js';

/**
 * Atomic fixed-window counter with an optional block period, shared by all
 * API instances through Redis (the established BullMQ datastore).
 *
 * KEYS[1] hits counter, KEYS[2] block marker
 * ARGV[1] window ms, ARGV[2] limit, ARGV[3] block ms
 * Returns {hits, windowRemainingMs, blocked(0|1), blockRemainingMs}
 */
const INCREMENT_SCRIPT = `
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
  local ttl = redis.call('PTTL', KEYS[1])
  return {hits, ttl, 1, blockTtl}
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  return {hits, ttl, 1, tonumber(ARGV[3])}
end
return {hits, ttl, 0, 0}
`;

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

const ERROR_LOG_WINDOW_MS = 30_000;

export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger('RateLimitStorage');
  private lastErrorLogAt = 0;

  constructor(
    private readonly redis: Pick<Redis, 'eval' | 'quit'>,
    private readonly keyPrefix: string,
  ) {}

  /**
   * Creates the storage and waits (bounded) for the Redis connection to be
   * ready before the application starts serving traffic. With the offline
   * queue disabled, commands issued before the connection is ready would fail
   * and be let through uncounted, so limits would not apply right after boot.
   * If Redis is unreachable at startup, the app still starts (fail-open) and
   * ioredis keeps reconnecting in the background.
   */
  static async create(
    connection: RedisOptions,
    keyPrefix: string,
    readyTimeoutMs = 5_000,
  ): Promise<RedisThrottlerStorage> {
    // Fail fast instead of queueing commands while Redis is unavailable.
    const client = new Redis({
      ...connection,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      lazyConnect: true,
    });
    client.on('error', (error) => {
      withoutCommandArguments(error);
      // Reported (throttled) from increment(); ioredis would otherwise log raw errors.
    });

    const storage = new RedisThrottlerStorage(client, keyPrefix);
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        client.connect(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('RATE_LIMIT_REDIS_CONNECT_TIMEOUT')), readyTimeoutMs);
        }),
      ]);
    } catch (error) {
      storage.logger.warn({
        msg: 'rate-limit storage not ready at startup; failing open until Redis is reachable',
        err: error,
      });
    } finally {
      clearTimeout(timer);
    }

    return storage;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const base = `${this.keyPrefix}${throttlerName}:${key}`;

    try {
      const [hits, windowMs, blocked, blockMs] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        2,
        `${base}:hits`,
        `${base}:block`,
        String(ttl),
        String(limit),
        String(blockDuration),
      )) as [number, number, number, number];

      return {
        totalHits: hits,
        timeToExpire: Math.max(0, Math.ceil(windowMs / 1000)),
        isBlocked: blocked === 1,
        timeToBlockExpire: blocked === 1 ? Math.max(1, Math.ceil(blockMs / 1000)) : 0,
      };
    } catch (error) {
      // Fail open: readiness already reports Redis as down and removes the
      // instance from rotation; blocking every request here would turn a
      // Redis outage into a full API outage.
      const now = Date.now();
      if (now - this.lastErrorLogAt >= ERROR_LOG_WINDOW_MS) {
        this.lastErrorLogAt = now;
        this.logger.warn({ msg: 'rate-limit storage unavailable; allowing request', err: error });
      }

      return { totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }
}
