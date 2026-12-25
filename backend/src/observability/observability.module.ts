import {
  Global,
  Module,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';

import { ApiExceptionFilter } from './api-exception.filter.js';
import { RequestContextMiddleware } from './request-context.middleware.js';

/**
 * Cross-cutting operational concerns: request context and IDs, the API
 * error envelope and request completion logging. Registered at module
 * level (not in main.ts) so that every app instance, including the e2e
 * test application, behaves identically.
 *
 * The JSON logger itself is installed in main.ts via `app.useLogger`.
 */
@Global()
@Module({
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class ObservabilityModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
