import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { createTestAccount, type TestAccount } from './test-account.js';

export interface LoggedInSession {
  accessToken: string;
  refreshToken: string;
}

/**
 * Registers through the real endpoint, then marks the account verified in the
 * database. Email verification itself is covered by authentication.e2e-spec.
 */
export async function createVerifiedAccount(
  app: INestApplication,
  prisma: PrismaService,
): Promise<TestAccount & { userId: string }> {
  const account = createTestAccount();

  await request(app.getHttpServer()).post('/auth/register').send(account).expect(201);

  const user = await prisma.user.update({
    where: { email: account.email },
    data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
    select: { id: true },
  });

  return { ...account, userId: user.id };
}

export function refreshTokenFrom(setCookie: string[] | string | undefined): string {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const cookie = cookies.find((value) => value.startsWith('femme_refresh='));

  if (!cookie) {
    throw new Error('femme_refresh cookie was not returned.');
  }

  return cookie.split(';')[0].slice('femme_refresh='.length);
}

export async function login(
  app: INestApplication,
  account: TestAccount,
  userAgent = 'e2e-device',
): Promise<LoggedInSession> {
  const response = await request(app.getHttpServer())
    .post('/auth/login')
    .set('User-Agent', userAgent)
    .send({ email: account.email, password: account.password })
    .expect(200);

  return {
    accessToken: response.body.accessToken as string,
    refreshToken: refreshTokenFrom(response.headers['set-cookie']),
  };
}

export async function refresh(
  app: INestApplication,
  refreshToken: string,
  userAgent = 'e2e-device',
): Promise<request.Response> {
  return request(app.getHttpServer())
    .post('/auth/refresh')
    .set('User-Agent', userAgent)
    .set('Cookie', `femme_refresh=${refreshToken}`);
}
