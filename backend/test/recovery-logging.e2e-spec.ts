import { Logger, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { base32Encode } from '../src/modules/authentication/mfa/totp.js';
import { JsonLogger } from '../src/observability/json-logger.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { beginMfaLogin, enrolMfa, freshCode, requestResetToken } from './helpers/mfa-flow.js';
import { createTestAccount } from './helpers/test-account.js';

/**
 * M1.2 privacy review evidence: every recovery and MFA flow runs with the
 * production JSON logger at debug level, and no log line may contain a reset
 * token, MFA challenge token, access token, recovery code, TOTP secret,
 * password or email address (SEC-018 logging rule).
 */
describe('Recovery and MFA flows log no secrets (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const lines: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const logger = new JsonLogger({ level: 'debug', write: (line) => lines.push(line) });
    app.useLogger(logger);
    Logger.overrideLogger(logger);
  });

  afterAll(async () => {
    Logger.overrideLogger(true);
    await app?.close();
  });

  it('keeps tokens, codes, secrets, passwords and addresses out of every log line', async () => {
    const http = () => request(app.getHttpServer());
    const secrets: string[] = [];

    const account = await createVerifiedAccount(app, prisma);
    const unknown = createTestAccount().email;
    secrets.push(account.email, account.password, unknown);

    const session = await login(app, account);
    secrets.push(session.accessToken, session.refreshToken);

    // Password reset: unknown and known address, wrong and right completion.
    await http().post('/auth/password-reset/request').send({ email: unknown }).expect(202);
    const resetToken = await requestResetToken(app, account.email);
    const newPassword = 'Femme-Logging-Review-Pw!';
    secrets.push(resetToken, newPassword);
    await http().post('/auth/password-reset/confirm').send({ token: 'x'.repeat(43), newPassword }).expect(400);
    await http().post('/auth/password-reset/confirm').send({ token: resetToken, newPassword }).expect(200);

    // MFA enrolment, failed and successful challenge, recovery code, step-up.
    const relogin = await login(app, { email: account.email, password: newPassword });
    secrets.push(relogin.accessToken);
    const mfa = await enrolMfa(app, prisma, { ...account, password: newPassword }, relogin.accessToken);
    secrets.push(base32Encode(mfa.secret), ...mfa.recoveryCodes, ...mfa.recoveryCodes.map((code) => code.replace('-', '')));

    const challenge = await beginMfaLogin(app, { email: account.email, password: newPassword });
    secrets.push(challenge);
    await http().post('/auth/login/mfa').send({ mfaToken: challenge, code: '000000' }).expect(401);
    const signedIn = await http()
      .post('/auth/login/mfa')
      .send({ mfaToken: challenge, recoveryCode: mfa.recoveryCodes[0] })
      .expect(200);
    secrets.push(signedIn.body.accessToken as string);

    await http()
      .post('/auth/mfa/step-up')
      .set('Authorization', `Bearer ${signedIn.body.accessToken}`)
      .send({ code: await freshCode(prisma, account.userId, mfa.secret) })
      .expect(200);

    // Lockdown and the reset link it emails.
    await http()
      .post('/auth/lockdown')
      .set('Authorization', `Bearer ${signedIn.body.accessToken}`)
      .expect(200);
    await new Promise((resolve) => setTimeout(resolve, 1_000));

    // The logger was really in use: email delivery is logged for these flows.
    expect(lines.some((line) => line.includes('Password reset email accepted by the SMTP server.'))).toBe(true);

    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();

      for (const secret of secrets) {
        expect(line.toLowerCase()).not.toContain(secret.toLowerCase());
      }
    }
  });
});
