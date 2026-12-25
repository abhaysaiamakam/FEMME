import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login, refresh, refreshTokenFrom } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import {
  beginMfaLogin,
  currentCode,
  enrolMfa,
  freshCode,
  requestResetToken,
} from './helpers/mfa-flow.js';

/** IDN-037 (TOTP + recovery codes, step-up) and IDN-070 (new device). */
describe('Multi-factor authentication (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function enrolledAccount() {
    const account = await createVerifiedAccount(app, prisma);
    const session = await login(app, account);
    const mfa = await enrolMfa(app, prisma, account, session.accessToken);
    return { account, session, ...mfa };
  }

  describe('enrolment', () => {
    it('requires the current password to start, and stores the secret encrypted', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const { accessToken } = await login(app, account);

      const wrong = await http()
        .post('/auth/mfa/totp/setup')
        .set(bearer(accessToken))
        .send({ password: 'not-the-password' })
        .expect(401);
      expect(wrong.body.error).toBe('PASSWORD_INVALID');

      const setup = await http()
        .post('/auth/mfa/totp/setup')
        .set(bearer(accessToken))
        .send({ password: account.password })
        .expect(200);

      expect(setup.body.secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\/FEMME:/);

      const factor = await prisma.mfaTotpFactor.findUniqueOrThrow({ where: { userId: account.userId } });
      expect(factor.enabledAt).toBeNull();
      expect(factor.secretCiphertext).toMatch(/^v1\./);
      expect(factor.secretCiphertext).not.toContain(setup.body.secret);

      // Pending enrolment does not change sign-in.
      const signIn = await http().post('/auth/login').send({ email: account.email, password: account.password }).expect(200);
      expect(signIn.body.accessToken).toEqual(expect.any(String));
    });

    it('enables MFA only with a valid code and returns 10 recovery codes once', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const { accessToken } = await login(app, account);

      await http()
        .post('/auth/mfa/totp/setup')
        .set(bearer(accessToken))
        .send({ password: account.password })
        .expect(200);

      const invalid = await http()
        .post('/auth/mfa/totp/confirm')
        .set(bearer(accessToken))
        .send({ code: '000000' })
        .expect(400);
      expect(invalid.body.error).toBe('MFA_CODE_INVALID');

      const { recoveryCodes } = await enrolMfa(app, prisma, account, accessToken);
      expect(recoveryCodes).toHaveLength(10);

      const stored = await prisma.mfaRecoveryCode.findMany({ where: { userId: account.userId } });
      expect(stored).toHaveLength(10);
      for (const code of recoveryCodes) {
        expect(stored.some((row) => row.codeHash.includes(code.replace('-', '')))).toBe(false);
      }

      const status = await http().get('/auth/mfa').set(bearer(accessToken)).expect(200);
      expect(status.body).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 });

      // A second enrolment is refused while MFA is enabled.
      await http()
        .post('/auth/mfa/totp/setup')
        .set(bearer(accessToken))
        .send({ password: account.password })
        .expect(409);

      const audit = await prisma.auditEvent.findFirst({
        where: { actorId: account.userId, resourceType: 'MFA_FACTOR' },
      });
      expect(audit?.metadata).toMatchObject({ operation: 'mfa_enabled' });
    });

    it('requires authentication for every MFA route', async () => {
      await http().get('/auth/mfa').expect(401);
      await http().post('/auth/mfa/totp/setup').send({ password: 'x' }).expect(401);
      await http().post('/auth/mfa/step-up').send({ code: '123456' }).expect(401);
      await http().post('/auth/mfa/disable').send({ password: 'x' }).expect(401);
    });
  });

  describe('sign-in challenge', () => {
    it('withholds the session until the second factor, then signs in', async () => {
      const { account, secret } = await enrolledAccount();

      const first = await http().post('/auth/login').send({ email: account.email, password: account.password }).expect(200);
      expect(first.body).toEqual({
        mfaRequired: true,
        mfaToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        expiresAt: expect.any(String),
      });
      expect(first.body.accessToken).toBeUndefined();
      expect(first.headers['set-cookie']).toBeUndefined();

      const code = await freshCode(prisma, account.userId, secret);
      const done = await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: first.body.mfaToken, code })
        .expect(200);

      expect(done.body.accessToken).toEqual(expect.any(String));
      const refreshToken = refreshTokenFrom(done.headers['set-cookie']);
      await http().get('/auth/sessions').set(bearer(done.body.accessToken)).expect(200);

      // The challenge is single-use.
      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: first.body.mfaToken, code: currentCode(secret, 1) })
        .expect(401);

      // Step-up state survives refresh rotation.
      const rotated = await refresh(app, refreshToken);
      expect(rotated.status).toBe(200);
      const live = await prisma.authSession.findFirstOrThrow({
        where: { userId: account.userId, revokedAt: null, rotatedAt: null },
      });
      expect(live.mfaVerifiedAt).not.toBeNull();
    });

    it('rejects a replayed TOTP code', async () => {
      const { account, secret } = await enrolledAccount();
      const code = await freshCode(prisma, account.userId, secret);

      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), code })
        .expect(200);

      const replay = await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), code })
        .expect(401);
      expect(replay.body.error).toBe('MFA_CODE_INVALID');
    });

    it('accepts each recovery code exactly once', async () => {
      const { account, recoveryCodes, session } = await enrolledAccount();

      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), recoveryCode: recoveryCodes[0].toUpperCase() })
        .expect(200);

      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), recoveryCode: recoveryCodes[0] })
        .expect(401);

      const status = await http().get('/auth/mfa').set(bearer(session.accessToken)).expect(200);
      expect(status.body.recoveryCodesRemaining).toBe(9);

      const audit = await prisma.auditEvent.findFirst({
        where: { actorId: account.userId, resourceType: 'MFA_RECOVERY_CODES' },
      });
      expect(audit?.metadata).toEqual({ operation: 'mfa_recovery_code_used', remaining: 9 });
    });

    it('invalidates a challenge after 5 wrong codes, even for a correct sixth', async () => {
      const { account, secret } = await enrolledAccount();
      const mfaToken = await beginMfaLogin(app, account);

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await http().post('/auth/login/mfa').send({ mfaToken, code: '000000' }).expect(401);
      }

      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken, code: await freshCode(prisma, account.userId, secret) })
        .expect(401);
    });

    it('caps parallel guesses against one challenge at 5', async () => {
      const { account } = await enrolledAccount();
      const mfaToken = await beginMfaLogin(app, account);

      await Promise.all(
        Array.from({ length: 12 }, () => http().post('/auth/login/mfa').send({ mfaToken, code: '000000' })),
      );

      const challenge = await prisma.mfaLoginChallenge.findFirstOrThrow({ where: { userId: account.userId } });
      expect(challenge.attempts).toBe(5);
    });

    it('rejects an expired challenge', async () => {
      const { account, secret } = await enrolledAccount();
      const mfaToken = await beginMfaLogin(app, account);

      await prisma.mfaLoginChallenge.updateMany({
        where: { userId: account.userId },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });

      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken, code: await freshCode(prisma, account.userId, secret) })
        .expect(401);
    });

    it('validates the challenge body', async () => {
      await http().post('/auth/login/mfa').send({ mfaToken: 'short', code: '123456' }).expect(400);
      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: 'a'.repeat(43), code: '123456', recoveryCode: 'abcde-fghjk' })
        .expect(400);
      await http().post('/auth/login/mfa').send({ mfaToken: 'a'.repeat(43) }).expect(400);
    });

    it('locks second-factor checks after 10 consecutive wrong codes across challenges', async () => {
      const { account, secret } = await enrolledAccount();

      for (let challenge = 0; challenge < 2; challenge += 1) {
        const mfaToken = await beginMfaLogin(app, account);

        for (let attempt = 0; attempt < 5; attempt += 1) {
          await http().post('/auth/login/mfa').send({ mfaToken, code: '000000' });
        }
      }

      const locked = await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), code: await freshCode(prisma, account.userId, secret) })
        .expect(429);
      expect(locked.body.error).toBe('MFA_TEMPORARILY_LOCKED');

      const factor = await prisma.mfaTotpFactor.findUniqueOrThrow({ where: { userId: account.userId } });
      expect(factor.lockedUntil?.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    });
  });

  describe('lost device (IDN-070)', () => {
    it('signs out the lost device remotely; a new device needs the second factor', async () => {
      const { account, secret, session: laptop } = await enrolledAccount();

      // The lost phone had a session too.
      const phoneLogin = await http()
        .post('/auth/login/mfa')
        .set('User-Agent', 'lost-phone')
        .send({
          mfaToken: await beginMfaLogin(app, account, 'lost-phone'),
          code: await freshCode(prisma, account.userId, secret),
        })
        .expect(200);

      const sessions = await http().get('/auth/sessions').set(bearer(laptop.accessToken)).expect(200);
      const phone = (sessions.body.data as Array<{ id: string; userAgent: string }>).find(
        (entry) => entry.userAgent === 'lost-phone',
      );
      expect(phone).toBeDefined();

      await http().delete(`/auth/sessions/${phone?.id}`).set(bearer(laptop.accessToken)).expect(204);
      await http().get('/auth/sessions').set(bearer(phoneLogin.body.accessToken)).expect(401);

      // Password alone is not enough on the replacement device.
      const newDevice = await http().post('/auth/login').set('User-Agent', 'new-phone').send({ email: account.email, password: account.password }).expect(200);
      expect(newDevice.body.mfaRequired).toBe(true);
      expect(newDevice.body.accessToken).toBeUndefined();
    });
  });

  describe('step-up for sensitive actions', () => {
    it('requires a recent second factor to disable MFA or regenerate codes', async () => {
      const { account, secret, recoveryCodes, session } = await enrolledAccount();

      // Age the session's verification beyond the 10-minute window.
      await prisma.authSession.updateMany({
        where: { userId: account.userId },
        data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60_000) },
      });

      const blocked = await http()
        .post('/auth/mfa/disable')
        .set(bearer(session.accessToken))
        .send({ password: account.password })
        .expect(403);
      expect(blocked.body.error).toBe('MFA_STEP_UP_REQUIRED');
      await http().post('/auth/mfa/recovery-codes').set(bearer(session.accessToken)).expect(403);

      const wrong = await http()
        .post('/auth/mfa/step-up')
        .set(bearer(session.accessToken))
        .send({ code: '000000' })
        .expect(401);
      expect(wrong.body.error).toBe('MFA_CODE_INVALID');

      const stepUp = await http()
        .post('/auth/mfa/step-up')
        .set(bearer(session.accessToken))
        .send({ code: await freshCode(prisma, account.userId, secret) })
        .expect(200);
      expect(stepUp.body.method).toBe('totp');

      const regenerated = await http().post('/auth/mfa/recovery-codes').set(bearer(session.accessToken)).expect(200);
      expect(regenerated.body.recoveryCodes).toHaveLength(10);

      // Old recovery codes stop working.
      await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), recoveryCode: recoveryCodes[1] })
        .expect(401);

      // Disabling still needs the password.
      await http()
        .post('/auth/mfa/disable')
        .set(bearer(session.accessToken))
        .send({ password: 'wrong-password-123' })
        .expect(401);
      await http()
        .post('/auth/mfa/disable')
        .set(bearer(session.accessToken))
        .send({ password: account.password })
        .expect(204);

      const status = await http().get('/auth/mfa').set(bearer(session.accessToken)).expect(200);
      expect(status.body).toEqual({ enabled: false, enabledAt: null, recoveryCodesRemaining: 0 });
      expect(await prisma.mfaRecoveryCode.count({ where: { userId: account.userId } })).toBe(0);

      const signIn = await http().post('/auth/login').send({ email: account.email, password: account.password }).expect(200);
      expect(signIn.body.mfaRequired).toBeUndefined();
    });

    it('scopes step-up to the session that performed it', async () => {
      const { account, secret, session: first } = await enrolledAccount();

      const second = await http()
        .post('/auth/login/mfa')
        .send({ mfaToken: await beginMfaLogin(app, account), code: await freshCode(prisma, account.userId, secret) })
        .expect(200);

      await prisma.authSession.updateMany({
        where: { userId: account.userId },
        data: { mfaVerifiedAt: new Date(Date.now() - 11 * 60_000) },
      });

      await http()
        .post('/auth/mfa/step-up')
        .set(bearer(second.body.accessToken))
        .send({ code: await freshCode(prisma, account.userId, secret) })
        .expect(200);

      await http().post('/auth/mfa/recovery-codes').set(bearer(second.body.accessToken)).expect(200);
      await http().post('/auth/mfa/recovery-codes').set(bearer(first.accessToken)).expect(403);
    });

    it('does not ask users without MFA for a second factor', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const { accessToken } = await login(app, account);

      await http().post('/auth/mfa/recovery-codes').set(bearer(accessToken)).expect(400);
    });
  });

  describe('password reset with MFA enrolled (IDN-077)', () => {
    it('needs the second factor too, and then starts no recovery hold', async () => {
      const { account, secret } = await enrolledAccount();
      const token = await requestResetToken(app, account.email);
      const newPassword = 'Femme-Reset-With-Mfa-Pw!';

      const withoutFactor = await http()
        .post('/auth/password-reset/confirm')
        .send({ token, newPassword })
        .expect(401);
      expect(withoutFactor.body.error).toBe('MFA_REQUIRED');

      await http().post('/auth/password-reset/confirm').send({ token, newPassword, code: '000000' }).expect(401);

      await http()
        .post('/auth/password-reset/confirm')
        .send({ token, newPassword, code: await freshCode(prisma, account.userId, secret) })
        .expect(200);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: account.userId } });
      expect(user.recoveryHoldUntil).toBeNull();

      const audit = await prisma.auditEvent.findFirst({
        where: { actorId: account.userId, resourceType: 'ACCOUNT_CREDENTIALS' },
      });
      expect(audit?.metadata).toMatchObject({ secondFactor: 'totp', recoveryHold: false });
    });

    it('limits second-factor attempts per reset link to 5', async () => {
      const { account, secret } = await enrolledAccount();
      const token = await requestResetToken(app, account.email);
      const newPassword = 'Femme-Reset-Attempts-Pw!';

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await http().post('/auth/password-reset/confirm').send({ token, newPassword, code: '000000' }).expect(401);
      }

      const exhausted = await http()
        .post('/auth/password-reset/confirm')
        .send({ token, newPassword, code: await freshCode(prisma, account.userId, secret) })
        .expect(400);
      expect(exhausted.body.message).toBe('Invalid or expired password reset link.');
    });

    it('accepts a recovery code when the device is lost', async () => {
      const { account, recoveryCodes } = await enrolledAccount();
      const token = await requestResetToken(app, account.email);

      await http()
        .post('/auth/password-reset/confirm')
        .send({ token, newPassword: 'Femme-Reset-Recovery-Pw!', recoveryCode: recoveryCodes[2] })
        .expect(200);
    });
  });
});
