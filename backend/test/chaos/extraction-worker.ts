/**
 * Test-only worker process (M0.5 W2/W3, NFR-002 and OPS-003).
 *
 * Runs the real `DocumentExtractionProcessor`, resolved from Nest DI with its
 * real dependencies (PostgreSQL, audit, access control, private storage), in
 * a BullMQ worker that differs from production only in what the test needs:
 * - an isolated queue prefix (`CHAOS_QUEUE_PREFIX`), so no other worker can
 *   take the test's jobs;
 * - short lock and stall settings (`CHAOS_LOCK_MS`, `CHAOS_STALLED_MS`,
 *   `CHAOS_MAX_STALLED`), so a crash is detected within seconds.
 *
 * With `CHAOS_HOLD_AFTER_PROCESS=1` the worker reports the processor's result
 * to the parent and then never completes the job: the parent kills it after
 * the extraction committed but before BullMQ acknowledged the job.
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';

import { PrismaModule } from '../../src/database/prisma/prisma.module.js';
import { AccessControlModule } from '../../src/modules/access-control/access-control.module.js';
import { AuditModule } from '../../src/modules/audit/audit.module.js';
import { DocumentExtractionProcessor } from '../../src/modules/document-processing/document-extraction.processor.js';
import {
  DOCUMENT_PROCESSING_QUEUE,
  getRedisConnectionOptions,
} from '../../src/modules/document-processing/document-processing.constants.js';
import { PrivateStorageModule } from '../../src/modules/private-storage/private-storage.module.js';

@Module({
  imports: [
    // Settings come only from the test process's environment (.env.e2e), never a .env file.
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
    PrismaModule,
    AuditModule,
    AccessControlModule,
    PrivateStorageModule,
  ],
  providers: [DocumentExtractionProcessor],
})
class ChaosWorkerModule {}

function setting(name: string): number {
  const value = Number(process.env[name]);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} is required`);
  return value;
}

const prefix = process.env.CHAOS_QUEUE_PREFIX;
if (!prefix?.startsWith('femme-chaos-')) throw new Error('CHAOS_QUEUE_PREFIX must be an isolated femme-chaos- prefix');

const context = await NestFactory.createApplicationContext(ChaosWorkerModule, { logger: ['error', 'warn'] });
const processor = context.get(DocumentExtractionProcessor);
const holdAfterProcess = process.env.CHAOS_HOLD_AFTER_PROCESS === '1';

const worker = new Worker(
  DOCUMENT_PROCESSING_QUEUE,
  async (job) => {
    const result = await processor.process(job);
    if (holdAfterProcess) {
      process.send?.({ type: 'processed', result });
      await new Promise(() => undefined);
    }
    return result;
  },
  {
    connection: getRedisConnectionOptions(),
    prefix,
    concurrency: 2,
    lockDuration: setting('CHAOS_LOCK_MS'),
    stalledInterval: setting('CHAOS_STALLED_MS'),
    maxStalledCount: setting('CHAOS_MAX_STALLED'),
  },
);

// Bind the processor's @OnWorkerEvent handlers as @nestjs/bullmq's explorer
// does (`worker.on(eventName, instance[key].bind(instance))`). The metadata
// key is ON_WORKER_EVENT_METADATA in @nestjs/bullmq, which does not export it.
const prototype = Object.getPrototypeOf(processor) as Record<string, unknown>;
for (const key of Object.getOwnPropertyNames(prototype)) {
  const method = prototype[key];
  if (typeof method !== 'function') continue;
  const event = Reflect.getMetadata('bullmq:worker_events_metadata', method) as { eventName: string } | undefined;
  if (event) worker.on(event.eventName as 'failed', (method as (...args: unknown[]) => unknown).bind(processor));
}

await worker.waitUntilReady();
process.send?.({ type: 'ready' });
