import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { IdempotencyService } from './idempotency.service.js';
import { OfflineOperationInterceptor } from './offline-operation.js';

/** M2.6 (ADR-054): idempotency keys for patient health-record creates; M2.9: offline replays. */
@Global()
@Module({
  providers: [IdempotencyService, { provide: APP_INTERCEPTOR, useClass: OfflineOperationInterceptor }],
  exports: [IdempotencyService],
})
export class IdempotencyModule {}
