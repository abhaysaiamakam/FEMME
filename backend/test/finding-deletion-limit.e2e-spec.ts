import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M11.4 DEL10: attempts at deleting a summary are limited. Limits are off in other suites, so this one turns them on. */
describe('Deleting a summary is rate limited (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const settings = { RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_KEY_PREFIX: `e2e-del-${randomUUID()}:` };
  const saved = Object.keys(settings).map((key) => [key, process.env[key]] as const);

  beforeAll(async () => {
    Object.assign(process.env, settings);
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('allows five attempts a minute, whether or not the summary exists', async () => {
    const her = await createVerifiedAccount(app, prisma);
    users.push(her.userId);
    const auth = { Authorization: `Bearer ${(await login(app, her)).accessToken}` };
    const attempt = (password: string) => request(app.getHttpServer()).delete('/health/findings/any').set(auth).send({ confirm: 'DELETE', password });
    for (let index = 0; index < 5; index += 1) await attempt('wrong-password-123').expect(401);
    const blocked = await attempt(her.password).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  }, 60_000);
});
