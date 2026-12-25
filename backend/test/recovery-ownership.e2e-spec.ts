import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { HealthEventType, SharePermissionStatus } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login, type LoggedInSession } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, PASSWORD_RESET_SUBJECT, waitForEmail } from './helpers/mailpit.js';
import { beginMfaLogin, enrolMfa, requestResetToken } from './helpers/mfa-flow.js';

/**
 * IDN-080 (derived from IDN-030): account recovery never changes who owns a
 * health record and never grants access to another person's records.
 *
 * Every flow is checked against an ownership snapshot of every table with a
 * `userId`, `ownerId` or `recipientId` column (security-state tables that
 * recovery is meant to change are excluded), plus HTTP reads of her own
 * records, another woman's unshared records and records shared with her.
 */
describe('Recovery preserves health-data ownership (e2e, IDN-080)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  /** Tables whose rows recovery legitimately creates, consumes or revokes. */
  const SECURITY_STATE_TABLES = new Set([
    'AuthSession',
    'EmailVerificationToken',
    'PasswordResetToken',
    'MfaTotpFactor',
    'MfaRecoveryCode',
    'MfaLoginChallenge',
    // M8.1: a sign-in from another device records it
    'KnownDevice',
  ]);
  /** M8.1: that sign-in also plans a security notice, at any moment. Only security notices are left out. */
  const WITHOUT_SECURITY_NOTICES: Record<string, string> = {
    Notification: `AND "category" <> 'SECURITY'`,
    NotificationDelivery: `AND "notificationId" NOT IN (SELECT "id" FROM "Notification" WHERE "category" = 'SECURITY')`,
  };

  let ownershipColumns: Array<{ table: string; column: string }> = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);

    const columns = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('userId', 'ownerId', 'recipientId')
      ORDER BY table_name, column_name
    `;
    ownershipColumns = columns
      .filter((row) => !SECURITY_STATE_TABLES.has(row.table_name))
      .map((row) => ({ table: row.table_name, column: row.column_name }));
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** `table:id:column=userId` for every row any of the users is attached to. */
  async function ownershipSnapshot(userIds: string[]): Promise<string[]> {
    const entries: string[] = [];

    for (const { table, column } of ownershipColumns) {
      // Identifiers come from information_schema, values are parameters.
      const rows = await prisma.$queryRawUnsafe<Array<{ id: string; owner: string }>>(
        `SELECT "id"::text AS id, "${column}" AS owner FROM "${table}" WHERE "${column}" = ANY($1::text[]) ${WITHOUT_SECURITY_NOTICES[table] ?? ''}`,
        userIds,
      );

      for (const row of rows) {
        entries.push(`${table}:${row.id}:${column}=${row.owner}`);
      }
    }

    return entries.sort();
  }

  async function createEvent(session: LoggedInSession, title: string): Promise<string> {
    const response = await http()
      .post('/health/events')
      .set(bearer(session.accessToken))
      .send({ type: HealthEventType.SYMPTOM, title, occurredAt: '2026-01-10T10:00:00.000Z' })
      .expect(201);

    return response.body.id as string;
  }

  function share(ownerId: string, recipientId: string) {
    return prisma.sharePermission.create({
      data: {
        ownerId,
        recipientId,
        scopes: ['HEALTH_TIMELINE'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'IDN-080 recovery ownership e2e',
        status: SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });
  }

  const readEvent = (session: LoggedInSession | string, eventId: string) =>
    http()
      .get(`/health/events/${eventId}`)
      .set(bearer(typeof session === 'string' ? session : session.accessToken));

  /** Her, a friend who shares a record domain with her, and a clinician she shares with. */
  async function scenario() {
    const her = await createVerifiedAccount(app, prisma);
    const friend = await createVerifiedAccount(app, prisma);
    const clinician = await createVerifiedAccount(app, prisma);

    const herSession = await login(app, her);
    const friendSession = await login(app, friend);

    const herEvents = [await createEvent(herSession, 'Her migraine'), await createEvent(herSession, 'Her cramps')];
    const friendShared = await createEvent(friendSession, 'Friend record shared with her');
    // Someone who never shared anything with her (domain shares cover every
    // record in the domain, so this must be a different owner).
    const strangerRecord = await createEvent(await login(app, clinician), 'Unshared record of another person');

    // The friend shares one record domain with her; she shares hers with a clinician.
    await share(friend.userId, her.userId);
    await share(her.userId, clinician.userId);

    const users = [her.userId, friend.userId, clinician.userId];
    const before = await ownershipSnapshot(users);
    expect(before.length).toBeGreaterThanOrEqual(6);

    return { her, friend, clinician, herSession, herEvents, friendShared, strangerRecord, users, before };
  }

  it('password reset by email alone: ownership unchanged, own records only, shared access held', async () => {
    const s = await scenario();

    // Baseline: the share works before recovery.
    await readEvent(s.herSession, s.friendShared).expect(200);

    const token = await requestResetToken(app, s.her.email);
    const newPassword = 'Femme-Ownership-Reset-Pw!';
    await http().post('/auth/password-reset/confirm').send({ token, newPassword }).expect(200);

    expect(await ownershipSnapshot(s.users)).toEqual(s.before);

    const recovered = await login(app, { email: s.her.email, password: newPassword });

    for (const id of s.herEvents) {
      const own = await readEvent(recovered, id).expect(200);
      expect(own.body.userId).toBe(s.her.userId);
    }

    // Another woman's records: unshared stays denied; shared is held after recovery.
    await readEvent(recovered, s.strangerRecord).expect(404);
    await readEvent(recovered, s.friendShared).expect(404);

    const denial = await prisma.auditEvent.findFirst({
      where: { actorId: s.her.userId, resourceId: s.friendShared, action: 'ACCESS_DENIED' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(denial?.metadata).toMatchObject({ reason: 'RECOVERY_HOLD' });
  });

  it('MFA recovery (recovery code) and lost-device sign-in: ownership unchanged, no new access', async () => {
    const s = await scenario();
    const { recoveryCodes } = await enrolMfa(app, prisma, s.her, s.herSession.accessToken);

    // Lost device: revoke the old session remotely from a second, MFA-verified device.
    const newDevice = await http()
      .post('/auth/login/mfa')
      .set('User-Agent', 'replacement-phone')
      .send({ mfaToken: await beginMfaLogin(app, s.her, 'replacement-phone'), recoveryCode: recoveryCodes[0] })
      .expect(200);

    const sessions = await http().get('/auth/sessions').set(bearer(newDevice.body.accessToken)).expect(200);
    const lost = (sessions.body.data as Array<{ id: string; current: boolean }>).find((entry) => !entry.current);
    await http().delete(`/auth/sessions/${lost?.id}`).set(bearer(newDevice.body.accessToken)).expect(204);
    await readEvent(s.herSession, s.herEvents[0]).expect(401);

    expect(await ownershipSnapshot(s.users)).toEqual(s.before);

    // Forgotten password with the device lost: reset with a recovery code.
    const token = await requestResetToken(app, s.her.email);
    const newPassword = 'Femme-Ownership-Mfa-Reset-Pw!';
    await http()
      .post('/auth/password-reset/confirm')
      .send({ token, newPassword, recoveryCode: recoveryCodes[1] })
      .expect(200);

    expect(await ownershipSnapshot(s.users)).toEqual(s.before);

    const signedIn = await http()
      .post('/auth/login/mfa')
      .send({
        mfaToken: await beginMfaLogin(app, { email: s.her.email, password: newPassword }),
        recoveryCode: recoveryCodes[2],
      })
      .expect(200);
    const token2 = signedIn.body.accessToken as string;

    for (const id of s.herEvents) {
      await readEvent(token2, id).expect(200);
    }

    // Re-verified with her second factor: no hold, the share works as before,
    // and nothing beyond it.
    await readEvent(token2, s.friendShared).expect(200);
    await readEvent(token2, s.strangerRecord).expect(404);
  });

  it('lockdown: ownership unchanged, her outgoing share suspended, nothing granted', async () => {
    const s = await scenario();
    const clinicianSession = await login(app, s.clinician);

    await readEvent(clinicianSession, s.herEvents[0]).expect(200);

    await http().post('/auth/lockdown').set(bearer(s.herSession.accessToken)).expect(200);

    expect(await ownershipSnapshot(s.users)).toEqual(s.before);

    // The clinician loses access through the suspended share.
    await readEvent(clinicianSession, s.herEvents[0]).expect(404);

    // Lockdown does not suspend shares she received, and her records stay hers.
    const incoming = await prisma.sharePermission.findFirstOrThrow({
      where: { ownerId: s.friend.userId, recipientId: s.her.userId },
    });
    expect(incoming.status).toBe(SharePermissionStatus.ACTIVE);

    const sentAfter = new Date(Date.now() - 60_000);
    const token = extractVerificationToken(await waitForEmail(s.her.email, PASSWORD_RESET_SUBJECT, sentAfter));
    const newPassword = 'Femme-Ownership-Lockdown-Pw!';
    await http().post('/auth/password-reset/confirm').send({ token, newPassword }).expect(200);

    expect(await ownershipSnapshot(s.users)).toEqual(s.before);

    const recovered = await login(app, { email: s.her.email, password: newPassword });
    await readEvent(recovered, s.herEvents[1]).expect(200);
    await readEvent(recovered, s.strangerRecord).expect(404);

    // Suspended shares stay suspended after reset (resume is owner-controlled, CON-012).
    await readEvent(clinicianSession, s.herEvents[1]).expect(404);
  });

  it('audits every recovery transition without health content', async () => {
    const s = await scenario();
    const token = await requestResetToken(app, s.her.email);
    await http().post('/auth/password-reset/confirm').send({ token, newPassword: 'Femme-Ownership-Audit-Pw!' }).expect(200);

    const relogin = await login(app, { email: s.her.email, password: 'Femme-Ownership-Audit-Pw!' });
    await http().post('/auth/lockdown').set(bearer(relogin.accessToken)).expect(200);

    const audits = await prisma.auditEvent.findMany({
      where: { actorId: s.her.userId, resourceType: { in: ['ACCOUNT_CREDENTIALS', 'ACCOUNT'] } },
    });
    const operations = audits.map((audit) => (audit.metadata as { operation?: string }).operation).sort((a, b) => (a ?? "").localeCompare(b ?? ""));
    expect(operations).toEqual(['account_lockdown', 'password_reset_completed']);

    const serialised = JSON.stringify(audits);
    expect(serialised).not.toContain('migraine');
    expect(serialised).not.toContain('cramps');
  });

  it('removes all recovery and MFA state when the account is deleted (cascade)', async () => {
    const s = await scenario();
    await enrolMfa(app, prisma, s.her, s.herSession.accessToken);
    await requestResetToken(app, s.her.email);
    await beginMfaLogin(app, s.her);

    await prisma.user.delete({ where: { id: s.her.userId } });

    const where = { userId: s.her.userId };
    expect(await prisma.passwordResetToken.count({ where })).toBe(0);
    expect(await prisma.mfaTotpFactor.count({ where })).toBe(0);
    expect(await prisma.mfaRecoveryCode.count({ where })).toBe(0);
    expect(await prisma.mfaLoginChallenge.count({ where })).toBe(0);
  });
});
