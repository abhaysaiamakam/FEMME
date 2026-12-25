import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { waitForVerificationEmail } from './helpers/mailpit.js';
import { createTestAccount } from './helpers/test-account.js';

/**
 * M1.1: authentication responses must not reveal whether an account exists
 * (SEC-010, IDN-031, R-04).
 */
describe('Account enumeration resistance (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const emails: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  const server = () => app.getHttpServer();

  it('returns an identical response for a new and an already registered email', async () => {
    const fresh = createTestAccount();
    const existing = createTestAccount();
    emails.push(fresh.email, existing.email);

    await request(server()).post('/auth/register').send(existing).expect(201);
    const startedAt = new Date();

    const newResponse = await request(server()).post('/auth/register').send(fresh);
    const duplicateResponse = await request(server())
      .post('/auth/register')
      .send({ email: existing.email.toUpperCase(), password: `${existing.password}-other` });

    expect(duplicateResponse.status).toBe(newResponse.status);
    expect(newResponse.status).toBe(201);
    expect(duplicateResponse.body).toEqual(newResponse.body);
    expect(newResponse.body).toEqual({
      message: 'If this email address can be registered, a verification email will be sent. Please check your inbox.',
    });

    // The new account receives its verification email; nothing changes for the existing one.
    await waitForVerificationEmail(fresh.email, startedAt);
    const users = await prisma.user.count({ where: { email: existing.email } });
    expect(users).toBe(1);
  });

  it('handles concurrent registrations of the same email without errors or leaks', async () => {
    const account = createTestAccount();
    emails.push(account.email);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => request(server()).post('/auth/register').send(account)),
    );

    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(responses.map((response) => JSON.stringify(response.body))).size).toBe(1);
    expect(await prisma.user.count({ where: { email: account.email } })).toBe(1);
  });

  it('returns the same login error for an unknown email and a wrong password', async () => {
    const known = await createVerifiedAccount(app, prisma);
    emails.push(known.email);

    const unknown = await request(server())
      .post('/auth/login')
      .send({ email: `nobody.${Date.now()}@femme.test`, password: 'Synthetic-Password-123' })
      .expect(401);
    const wrongPassword = await request(server())
      .post('/auth/login')
      .send({ email: known.email, password: 'Synthetic-Password-123' })
      .expect(401);

    const strip = (body: Record<string, unknown>) => ({ ...body, requestId: undefined });
    expect(strip(unknown.body)).toEqual(strip(wrongPassword.body));
    expect(unknown.body.message).toBe('Invalid email or password');
  });

  it('spends comparable time on unknown emails and wrong passwords', async () => {
    const known = await createVerifiedAccount(app, prisma);
    emails.push(known.email);

    const time = async (email: string) => {
      const started = process.hrtime.bigint();
      await request(server()).post('/auth/login').send({ email, password: 'Synthetic-Password-123' });
      return Number(process.hrtime.bigint() - started) / 1e6;
    };
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

    // Warm up both paths.
    await time(known.email);
    await time('warmup@femme.test');

    const unknownTimes: number[] = [];
    const knownTimes: number[] = [];
    for (let index = 0; index < 7; index += 1) {
      unknownTimes.push(await time(`nobody.${index}.${Date.now()}@femme.test`));
      knownTimes.push(await time(known.email));
    }

    // Without the dummy verification, unknown emails answered ~10x faster.
    expect(median(unknownTimes)).toBeGreaterThan(median(knownTimes) * 0.5);
  });
});
