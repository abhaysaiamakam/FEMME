import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, type ThrottlerModuleOptions } from '@nestjs/throttler';

import { getRedisConnectionOptions } from '../modules/document-processing/document-processing.constants.js';
import { FemmeThrottlerGuard } from './femme-throttler.guard.js';
import {
  accountTracker,
  loadRateLimitConfig,
  policyOf,
  type RateLimitConfig,
} from './rate-limit.policies.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

export const RATE_LIMIT_CONFIG = Symbol('RATE_LIMIT_CONFIG');

@Global()
@Module({
  providers: [
    { provide: RATE_LIMIT_CONFIG, useFactory: () => loadRateLimitConfig() },
    {
      provide: RedisThrottlerStorage,
      inject: [RATE_LIMIT_CONFIG],
      useFactory: (config: RateLimitConfig) =>
        RedisThrottlerStorage.create(getRedisConnectionOptions(), config.keyPrefix),
    },
  ],
  exports: [RATE_LIMIT_CONFIG, RedisThrottlerStorage],
})
class RateLimitInfrastructureModule {}

/**
 * Redis-backed rate limiting (SEC-012) applied globally through
 * FemmeThrottlerGuard. Policies: see rate-limit.policies.ts.
 */
@Module({
  imports: [
    RateLimitInfrastructureModule,
    ThrottlerModule.forRootAsync({
      inject: [RATE_LIMIT_CONFIG, RedisThrottlerStorage],
      useFactory: (
        config: RateLimitConfig,
        storage: RedisThrottlerStorage,
      ): ThrottlerModuleOptions => ({
        storage,
        errorMessage: 'Too many requests. Please try again later.',
        skipIf: () => !config.enabled,
        throttlers: [
          {
            name: 'default',
            limit: config.global.limit,
            ttl: config.global.ttlMs,
          },
          {
            name: 'auth',
            skipIf: (context) => !config.enabled || policyOf(context) === undefined,
            limit: (context) => config.ip[policyOf(context) ?? 'login'].limit,
            ttl: (context) => config.ip[policyOf(context) ?? 'login'].ttlMs,
            blockDuration: (context) => {
              const policy = config.ip[policyOf(context) ?? 'login'];
              return policy.blockMs ?? policy.ttlMs;
            },
          },
          {
            name: 'account',
            skipIf: (context) => {
              const policy = policyOf(context);
              return !config.enabled || policy === undefined || !config.account[policy];
            },
            getTracker: (request) => accountTracker(request),
            limit: (context) => config.account[policyOf(context) ?? 'login']?.limit ?? 1,
            ttl: (context) => config.account[policyOf(context) ?? 'login']?.ttlMs ?? 1_000,
            blockDuration: (context) => {
              const policy = config.account[policyOf(context) ?? 'login'];
              return policy?.blockMs ?? policy?.ttlMs ?? 1_000;
            },
          },
        ],
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: FemmeThrottlerGuard }],
})
export class SecurityModule {}
