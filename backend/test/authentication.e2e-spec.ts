
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import {
  extractVerificationToken,
  waitForVerificationEmail,
} from './helpers/mailpit.js';
import {
  createTestAccount,
  type TestAccount,
} from './helpers/test-account.js';

function extractRefreshToken(
  setCookie: string | string[] | undefined,
): string {
  if (!setCookie) {
    throw new Error('Set-Cookie header was not returned.');
  }

  const cookies = Array.isArray(setCookie)
    ? setCookie
    : [setCookie];

  const refreshCookie = cookies.find((cookie) =>
    cookie.startsWith('femme_refresh='),
  );

  if (!refreshCookie) {
    throw new Error('femme_refresh cookie was not returned.');
  }

  const token = refreshCookie
    .split(';')[0]
    .slice('femme_refresh='.length);

  if (!/^[A-Za-z0-9_-]{64}$/.test(token)) {
    throw new Error('Refresh cookie has an invalid format.');
  }

  return token;
}

function serializeCookies(
  setCookie: string | string[] | undefined,
): string {
  if (!setCookie) {
    throw new Error('Set-Cookie header was not returned.');
  }

  return Array.isArray(setCookie)
    ? setCookie.join(';')
    : setCookie;
}

describe('Authentication (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const accounts: TestAccount[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    try {
      for (const account of accounts) {
        await prisma.user.deleteMany({
          where: { email: account.email },
        });
      }
    } finally {
      await app.close();
    }
  });

  it('registers, verifies email, logs in and rotates refresh tokens', async () => {
    const account = createTestAccount();
    accounts.push(account);

    const registrationStartedAt = new Date();

    // 1. Registration
    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    const pendingUser = await prisma.user.findUnique({
      where: { email: account.email },
    });

    expect(pendingUser).not.toBeNull();
    expect(pendingUser?.status).toBe('PENDING_VERIFICATION');
    expect(pendingUser?.emailVerifiedAt).toBeNull();

    // 2. Retrieve the actual verification email.
    const email = await waitForVerificationEmail(
      account.email,
      registrationStartedAt,
    );

    const verificationToken = extractVerificationToken(email);

    // 3. Verify email.
    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const verifiedUser = await prisma.user.findUnique({
      where: { email: account.email },
    });

    expect(verifiedUser?.status).toBe('ACTIVE');
    expect(verifiedUser?.emailVerifiedAt).not.toBeNull();

    // 4. Verification token cannot be reused.
    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(400);

    // 5. Login.
    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', 'FEMME-E2E-Test')
      .send(account)
      .expect(200);

    expect(loginResponse.body.accessToken).toEqual(
      expect.any(String),
    );

    expect(loginResponse.body.user.email).toBe(account.email);
    expect(loginResponse.body.user.status).toBe('ACTIVE');

    const cookieHeader = loginResponse.headers['set-cookie'];

    const oldRefreshToken = extractRefreshToken(cookieHeader);

    expect(serializeCookies(cookieHeader)).toContain('HttpOnly');

    // 6. Rotate refresh token.
    const refreshResponse = await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', `femme_refresh=${oldRefreshToken}`)
      .set('User-Agent', 'FEMME-E2E-Refresh')
      .expect(200);

    expect(refreshResponse.body.accessToken).toEqual(
      expect.any(String),
    );

    const newCookieHeader = refreshResponse.headers['set-cookie'];

    const newRefreshToken = extractRefreshToken(newCookieHeader);

    expect(newRefreshToken).not.toBe(oldRefreshToken);

    // 7. Old refresh token must be rejected.
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', `femme_refresh=${oldRefreshToken}`)
      .expect(401);

    // 8. Reuse detection revokes the entire token family.
    const sessions = await prisma.authSession.findMany({
      where: { userId: verifiedUser!.id },
    });

    expect(sessions.length).toBeGreaterThanOrEqual(2);

    expect(
      sessions.every((session) => session.revokedAt !== null),
    ).toBe(true);

    // 9. Replacement token must also be rejected.
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', `femme_refresh=${newRefreshToken}`)
      .expect(401);
  });

  it('rejects login before email verification', async () => {
    const account = createTestAccount();
    accounts.push(account);

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send(account)
      .expect(401);
  });

  it('rejects registration with an invalid email address', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: 'not-an-email',
        password: `Femme-E2E-${randomUUID()}!`,
      })
      .expect(400);
  });
});
