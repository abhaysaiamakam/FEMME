import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { base32Decode, hotp, totpStep } from '../../src/modules/authentication/mfa/totp.js';
import { extractVerificationToken, PASSWORD_RESET_SUBJECT, waitForEmail } from './mailpit.js';
import type { TestAccount } from './test-account.js';

export interface EnrolledMfa {
  secret: Buffer;
  recoveryCodes: string[];
}

/** Current TOTP code for a secret. */
export function currentCode(secret: Buffer, offsetSteps = 0): string {
  return hotp(secret, totpStep(Date.now()) + offsetSteps);
}

/**
 * A code that has not been used yet. Replay protection (lastUsedStep) is
 * exercised by its own tests; flows that need several TOTP uses within one
 * 30-second step reset the marker first.
 */
export async function freshCode(prisma: PrismaService, userId: string, secret: Buffer): Promise<string> {
  await prisma.mfaTotpFactor.update({ where: { userId }, data: { lastUsedStep: null } });
  return currentCode(secret);
}

export async function enrolMfa(
  app: INestApplication,
  prisma: PrismaService,
  account: TestAccount & { userId: string },
  accessToken: string,
): Promise<EnrolledMfa> {
  const setup = await request(app.getHttpServer())
    .post('/auth/mfa/totp/setup')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ password: account.password })
    .expect(200);

  const secret = base32Decode(setup.body.secret as string);

  const confirm = await request(app.getHttpServer())
    .post('/auth/mfa/totp/confirm')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ code: currentCode(secret) })
    .expect(200);

  return { secret, recoveryCodes: confirm.body.recoveryCodes as string[] };
}

/** Password step of sign-in for an MFA-enrolled account. */
export async function beginMfaLogin(
  app: INestApplication,
  account: TestAccount,
  userAgent = 'e2e-device',
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/auth/login')
    .set('User-Agent', userAgent)
    .send({ email: account.email, password: account.password })
    .expect(200);

  if (response.body.mfaRequired !== true) {
    throw new Error('Expected an MFA challenge.');
  }

  return response.body.mfaToken as string;
}

export async function requestResetToken(
  app: INestApplication,
  email: string,
): Promise<string> {
  const sentAfter = new Date(Date.now() - 1_000);

  await request(app.getHttpServer()).post('/auth/password-reset/request').send({ email }).expect(202);

  const message = await waitForEmail(email, PASSWORD_RESET_SUBJECT, sentAfter);
  return extractVerificationToken(message);
}
