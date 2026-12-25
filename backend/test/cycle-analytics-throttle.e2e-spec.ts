import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M7.3: the two refresh routes are rate limited (six a minute), proved with limiting switched on (other suites run with
 * it off). The limit is the route's own; the global limit is raised so only it can answer 429.
 */
describe('Refresh routes are rate limited (e2e, M7.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved: Record<string, string | undefined> = {};
  const users: string[] = [];
  const settings: Record<string, string> = { RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_KEY_PREFIX: `e2e-m73-${randomUUID()}:`, RATE_LIMIT_GLOBAL_LIMIT: '500', RATE_LIMIT_GLOBAL_TTL_MS: '60000' };

  beforeAll(async () => {
    for (const [key, value] of Object.entries(settings)) { saved[key] = process.env[key]; process.env[key] = value; }
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });

  it.each(['/health/cycles/patterns/refresh', '/health/cycle-predictions/refresh'])('answers 429 with Retry-After from the seventh request in a minute on %s', async (path) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const token = (await login(app, created)).accessToken;
    const codes: number[] = [];
    let blocked: request.Response | undefined;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await request(app.getHttpServer()).post(path).set({ Authorization: `Bearer ${token}` });
      codes.push(response.status);
      if (response.status === 429) blocked = response;
    }
    // the first six are answered by the route (202, or 403 without consent); the rest are refused by the limit
    expect(codes.slice(0, 6).every((code) => code === 202 || code === 403)).toBe(true);
    expect(codes.slice(6)).toEqual([429, 429]);
    expect(Number(blocked!.headers['retry-after'])).toBeGreaterThan(0);
  });
});
