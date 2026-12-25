import type { INestApplication } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import request from 'supertest';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HealthEventType } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';

import { createTestApp } from '../test/helpers/create-test-app.js';
import {
  createTestAccount,
  type TestAccount,
} from '../test/helpers/test-account.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from '../test/helpers/mailpit.js';

const PAGE_SIZE = 100;
const TOTAL_EVENTS = 1_200;
const WARMUP_REQUESTS = 5;
const REQUESTS_PER_LEVEL = 25;

const CONCURRENCY_LEVELS = [1, 5, 10];

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1);
  return sorted[index];
}

function summarize(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;

  return {
    requests: values.length,
    medianMs: Number(percentile(values, 0.5).toFixed(3)),
    p95Ms: Number(percentile(values, 0.95).toFixed(3)),
    meanMs: Number(mean.toFixed(3)),
    minMs: Number(Math.min(...values).toFixed(3)),
    maxMs: Number(Math.max(...values).toFixed(3)),
  };
}

describe('Health Timeline HTTP performance benchmark', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let account: TestAccount | undefined;
  let benchmarkUserId: string | undefined;
  let accessToken: string | undefined;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    account = createTestAccount();
    const registrationStartedAt = new Date();

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    const email = await waitForVerificationEmail(
      account.email,
      registrationStartedAt,
    );

    const verificationToken = extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', 'FEMME-Health-Timeline-HTTP-Benchmark')
      .send(account)
      .expect(200);

    accessToken = loginResponse.body.accessToken;

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true },
    });

    if (!user) {
      throw new Error('Benchmark user was not created.');
    }

    benchmarkUserId = user.id;

    await prisma.healthEvent.createMany({
      data: Array.from({ length: TOTAL_EVENTS }, (_, index) => ({
        userId: benchmarkUserId!,
        type: HealthEventType.OTHER,
        title: `HTTP benchmark event ${index}`,
        description: 'Synthetic HTTP performance fixture',
        occurredAt: new Date(Date.UTC(2025, 0, 1) + index * 60_000),
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
      })),
    });

    console.log('\nHTTP BENCHMARK FIXTURE CREATED');
    console.log({
      database: 'femme_test (verified by e2e setup)',
      sourceRecords: TOTAL_EVENTS,
      pageSize: PAGE_SIZE,
      warmupRequests: WARMUP_REQUESTS,
      requestsPerConcurrencyLevel: REQUESTS_PER_LEVEL,
      concurrencyLevels: CONCURRENCY_LEVELS,
    });
  }, 120_000);

  afterAll(async () => {
    try {
      if (prisma && benchmarkUserId) {
        await prisma.healthEvent.deleteMany({
          where: { userId: benchmarkUserId },
        });

        if (account) {
          await prisma.user.deleteMany({
            where: { email: account.email },
          });
        }

        console.log('\nHTTP BENCHMARK FIXTURE CLEANED');
      }
    } finally {
      await app?.close();
    }
  }, 120_000);

  it('measures authenticated timeline HTTP latency under controlled concurrency', async () => {
    if (!accessToken || !benchmarkUserId) {
      throw new Error('HTTP benchmark setup is incomplete.');
    }

    const executeRequest = async (): Promise<number> => {
      const startedAt = performance.now();
const response: {
  status: number;
  body: {
    data: Array<{ id: string }>;
    pageInfo: {
      nextCursor: string | null;
      hasMore: boolean;
    };
  };
} = await request(app.getHttpServer())
        .get('/health/timeline')
        .query({ limit: PAGE_SIZE })
        .set('Authorization', `Bearer ${accessToken}`);

      const elapsedMs = performance.now() - startedAt;

      if (response.status !== 200) {
        throw new Error(
          `Timeline request failed: HTTP ${response.status}: ${JSON.stringify(
            response.body,
          )}`,
        );
      }

      if (
        !Array.isArray(response.body.data) ||
        response.body.data.length !== PAGE_SIZE
      ) {
        throw new Error(
          `Expected ${PAGE_SIZE} timeline events; received ${
            response.body.data?.length ?? 'invalid response'
          }.`,
        );
      }

      if (
        response.body.pageInfo?.hasMore !== true ||
        !response.body.pageInfo?.nextCursor
      ) {
        throw new Error('Timeline pagination metadata is invalid.');
      }

      return elapsedMs;
    };

    console.log('\nWARMING UP HTTP ENDPOINT');

    for (let i = 0; i < WARMUP_REQUESTS; i++) {
      await executeRequest();
    }

    const reports = [];

    for (const concurrency of CONCURRENCY_LEVELS) {
      let nextIndex = 0;
      const durations = new Array<number>(REQUESTS_PER_LEVEL);

      const worker = async () => {
        while (true) {
          const index = nextIndex++;

          if (index >= REQUESTS_PER_LEVEL) {
            return;
          }

          durations[index] = await executeRequest();
        }
      };

      const startedAt = performance.now();

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      const wallClockMs = performance.now() - startedAt;

      const report = {
        concurrency,
        ...summarize(durations),
        wallClockMs: Number(wallClockMs.toFixed(3)),
        errors: 0,
      };

      reports.push(report);

      console.log(`\nHTTP CONCURRENCY: ${concurrency}`);
      console.log(report);
    }

    expect(reports).toHaveLength(CONCURRENCY_LEVELS.length);

    console.log('\nHTTP BENCHMARK COMPLETED');
    console.log({
      endpoint: 'GET /health/timeline',
      measurement: 'local HTTP round-trip',
      includes: [
        'JWT authentication',
        'access-control authorization',
        'PostgreSQL query',
        'response mapping',
        'JSON serialization and local HTTP transfer',
      ],
      reports,
    });
  }, 120_000);
});
