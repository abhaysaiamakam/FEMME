import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp } from './helpers/create-test-app.js';

/**
 * M1.1: Redis-backed rate limiting (SEC-012, IDN-036, R-03). Runs with small
 * limits and an isolated key prefix; other suites run with limiting disabled.
 */
describe('Rate limiting (e2e)', () => {
  let app: INestApplication;
  const saved: Record<string, string | undefined> = {};

  const settings: Record<string, string> = {
    RATE_LIMIT_ENABLED: 'true',
    RATE_LIMIT_KEY_PREFIX: `e2e-rl-${randomUUID()}:`,
    RATE_LIMIT_GLOBAL_LIMIT: '45',
    RATE_LIMIT_GLOBAL_TTL_MS: '60000',
    RATE_LIMIT_IP_LOGIN_LIMIT: '8',
    RATE_LIMIT_IP_LOGIN_TTL_MS: '60000',
    RATE_LIMIT_IP_LOGIN_BLOCK_MS: '60000',
    RATE_LIMIT_ACCOUNT_LOGIN_LIMIT: '3',
    RATE_LIMIT_ACCOUNT_LOGIN_TTL_MS: '60000',
    RATE_LIMIT_ACCOUNT_LOGIN_BLOCK_MS: '60000',
    RATE_LIMIT_IP_REGISTER_LIMIT: '2',
    RATE_LIMIT_IP_REGISTER_TTL_MS: '60000',
    RATE_LIMIT_ACCOUNT_PASSWORD_RESET_REQUEST_LIMIT: '2',
    RATE_LIMIT_ACCOUNT_PASSWORD_RESET_REQUEST_TTL_MS: '60000',
    RATE_LIMIT_IP_MFA_CHALLENGE_LIMIT: '3',
    RATE_LIMIT_IP_MFA_CHALLENGE_TTL_MS: '60000',
    RATE_LIMIT_IP_MFA_CHALLENGE_BLOCK_MS: '60000',
    RATE_LIMIT_ACCOUNT_STAFF_LOGIN_LIMIT: '2',
    RATE_LIMIT_ACCOUNT_STAFF_LOGIN_TTL_MS: '60000',
    RATE_LIMIT_ACCOUNT_STAFF_LOGIN_BLOCK_MS: '60000',
  };

  beforeAll(async () => {
    for (const [key, value] of Object.entries(settings)) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const server = () => app.getHttpServer();
  const attemptLogin = (email: string) =>
    request(server()).post('/auth/login').send({ email, password: 'Synthetic-Password-123' });

  it('locks out repeated logins for one account (per-account limit) with a 429 envelope and Retry-After', async () => {
    const email = `victim.${randomUUID()}@femme.test`;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await attemptLogin(email)).status).toBe(401);
    }

    const blocked = await attemptLogin(email.toUpperCase()); // same account after normalisation

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.body).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many requests. Please try again later.',
      requestId: blocked.headers['x-request-id'],
    });
    expect(JSON.stringify(blocked.body)).not.toContain(email);
  });

  it('limits logins per IP across many different accounts', async () => {
    // The previous test sent 4 logins from this IP (3 + the per-account-blocked
    // 4th, which the per-IP throttler counted first). With an IP limit of 8,
    // exactly 4 more attempts are allowed, whatever the account.
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await attemptLogin(`spray.${attempt}.${randomUUID()}@femme.test`)).status);
    }

    expect(statuses).toEqual([401, 401, 401, 401, 429, 429]);
  });

  it('limits registrations per IP', async () => {
    const register = () =>
      request(server())
        .post('/auth/register')
        .send({ email: `reg.${randomUUID()}@femme.test`, password: 'Synthetic-Password-123' });

    expect((await register()).status).toBe(201);
    expect((await register()).status).toBe(201);
    const blocked = await register();

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits password reset requests per address (M1.2), identically for unknown addresses', async () => {
    const email = `reset.${randomUUID()}@femme.test`;
    const requestReset = (address: string) =>
      request(server()).post('/auth/password-reset/request').send({ email: address });

    expect((await requestReset(email)).status).toBe(202);
    expect((await requestReset(email)).status).toBe(202);

    const blocked = await requestReset(email.toUpperCase());
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(JSON.stringify(blocked.body)).not.toContain(email);

    // Another address is unaffected.
    expect((await requestReset(`other.${randomUUID()}@femme.test`)).status).toBe(202);
  });

  it('limits MFA sign-in challenge attempts per IP (M1.2)', async () => {
    const attempt = () =>
      request(server()).post('/auth/login/mfa').send({ mfaToken: 'a'.repeat(43), code: '000000' });

    const statuses: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      statuses.push((await attempt()).status);
    }

    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });

  it('limits staff sign-in attempts per staff email (M1.4)', async () => {
    const email = `staff.${randomUUID()}@staff.femme.test`;
    const attempt = () =>
      request(server()).post('/staff/auth/login').send({ email, password: 'Wrong-Password-123456', code: '000000' });

    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('applies the global per-IP limit to ordinary routes but never to health probes', async () => {
    let throttled: request.Response | undefined;

    for (let index = 0; index < 60 && !throttled; index += 1) {
      const response = await request(server()).get('/');
      if (response.status === 429) {
        throttled = response;
      }
    }

    expect(throttled?.status).toBe(429);
    expect(Number(throttled?.headers['retry-after'])).toBeGreaterThan(0);

    // Liveness and readiness stay reachable while the IP is throttled.
    await request(server()).get('/health/live').expect(200);
    const ready = await request(server()).get('/health/ready');
    expect(ready.status).not.toBe(429);
  });
});
