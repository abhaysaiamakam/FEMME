import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  createVerifiedAccount,
  login,
  refresh,
  refreshTokenFrom,
} from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M1.1: logout, session listing and revocation, rotation/replay and
 * concurrent revocation (IDN-032, IDN-035, SEC-011).
 */
describe('Sessions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const userIds: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  const server = () => app.getHttpServer();
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function account() {
    const created = await createVerifiedAccount(app, prisma);
    userIds.push(created.userId);
    return created;
  }

  async function expectRejected(accessToken: string) {
    await request(server()).get('/auth/sessions').set(bearer(accessToken)).expect(401);
  }

  async function expectAccepted(accessToken: string) {
    await request(server()).get('/auth/sessions').set(bearer(accessToken)).expect(200);
  }

  it('requires authentication for every session route', async () => {
    await request(server()).post('/auth/logout').expect(401);
    await request(server()).get('/auth/sessions').expect(401);
    await request(server()).delete('/auth/sessions').expect(401);
    await request(server()).delete(`/auth/sessions/${'a'.repeat(48)}`).expect(401);
  });

  it('logout invalidates the access token and the refresh token, and clears the cookie', async () => {
    const user = await account();
    const session = await login(app, user);

    const response = await request(server())
      .post('/auth/logout')
      .set(bearer(session.accessToken))
      .expect(204);

    expect(String(response.headers['set-cookie'])).toMatch(/femme_refresh=;/);
    await expectRejected(session.accessToken);
    expect((await refresh(app, session.refreshToken)).status).toBe(401);
  });

  it('logout revokes the whole family, including tokens issued by earlier refreshes', async () => {
    const user = await account();
    const first = await login(app, user);

    const rotated = await refresh(app, first.refreshToken);
    expect(rotated.status).toBe(200);
    const accessToken = rotated.body.accessToken as string;
    const refreshToken = refreshTokenFrom(rotated.headers['set-cookie']);

    await request(server()).post('/auth/logout').set(bearer(accessToken)).expect(204);

    await expectRejected(accessToken);
    expect((await refresh(app, refreshToken)).status).toBe(401);
    // Replay of the pre-rotation token is also rejected.
    expect((await refresh(app, first.refreshToken)).status).toBe(401);
  });

  it('lists one entry per signed-in device, stable across refresh, and marks the current one', async () => {
    const user = await account();
    const phone = await login(app, user, 'synthetic-phone');
    const laptop = await login(app, user, 'synthetic-laptop');

    const before = await request(server()).get('/auth/sessions').set(bearer(laptop.accessToken)).expect(200);
    expect(before.body.data).toHaveLength(2);

    const rotated = await refresh(app, phone.refreshToken, 'synthetic-phone');
    const phoneAccess = rotated.body.accessToken as string;

    const after = await request(server()).get('/auth/sessions').set(bearer(phoneAccess)).expect(200);
    const sessions = after.body.data as Array<Record<string, unknown>>;

    expect(sessions).toHaveLength(2);
    expect(new Set(sessions.map((s) => s.id))).toEqual(new Set(before.body.data.map((s: { id: string }) => s.id)));
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions.find((s) => s.current)?.userAgent).toBe('synthetic-phone');

    for (const entry of sessions) {
      expect(Object.keys(entry).sort()).toEqual(['createdAt', 'current', 'expiresAt', 'id', 'lastUsedAt', 'userAgent']);
      expect(entry.id).toMatch(/^[a-f0-9]{48}$/);
    }
    expect(JSON.stringify(sessions)).not.toMatch(/refreshTokenHash|ipAddress|familyId/);
  });

  it('revokes another device by ID while the current session keeps working', async () => {
    const user = await account();
    const phone = await login(app, user, 'synthetic-phone');
    const laptop = await login(app, user, 'synthetic-laptop');

    const list = await request(server()).get('/auth/sessions').set(bearer(laptop.accessToken)).expect(200);
    const phoneId = (list.body.data as Array<{ id: string; current: boolean }>).find((s) => !s.current)!.id;

    const response = await request(server())
      .delete(`/auth/sessions/${phoneId}`)
      .set(bearer(laptop.accessToken))
      .expect(204);

    expect(response.headers['set-cookie']).toBeUndefined();
    await expectRejected(phone.accessToken);
    expect((await refresh(app, phone.refreshToken)).status).toBe(401);
    await expectAccepted(laptop.accessToken);
  });

  it('returns 404 for unknown, malformed or another user\'s session IDs', async () => {
    const owner = await account();
    const other = await account();
    const ownerSession = await login(app, owner);
    const otherSession = await login(app, other);

    const otherId = (
      await request(server()).get('/auth/sessions').set(bearer(otherSession.accessToken))
    ).body.data[0].id as string;

    await request(server()).delete(`/auth/sessions/${otherId}`).set(bearer(ownerSession.accessToken)).expect(404);
    await request(server()).delete(`/auth/sessions/${'0'.repeat(48)}`).set(bearer(ownerSession.accessToken)).expect(404);
    await request(server()).delete('/auth/sessions/not-a-session').set(bearer(ownerSession.accessToken)).expect(404);

    await expectAccepted(otherSession.accessToken);
  });

  it('signs out other devices with keepCurrent=true', async () => {
    const user = await account();
    const sessions = await Promise.all([1, 2, 3].map((n) => login(app, user, `device-${n}`)));
    const current = await login(app, user, 'current-device');

    const response = await request(server())
      .delete('/auth/sessions?keepCurrent=true')
      .set(bearer(current.accessToken))
      .expect(200);

    expect(response.body).toEqual({ sessionsRevoked: 3 });
    expect(response.headers['set-cookie']).toBeUndefined();
    for (const session of sessions) {
      await expectRejected(session.accessToken);
      expect((await refresh(app, session.refreshToken)).status).toBe(401);
    }
    await expectAccepted(current.accessToken);
  });

  it('signs out everywhere, including the current session', async () => {
    const user = await account();
    const a = await login(app, user, 'a');
    const b = await login(app, user, 'b');

    const response = await request(server()).delete('/auth/sessions').set(bearer(a.accessToken)).expect(200);

    expect(response.body).toEqual({ sessionsRevoked: 2 });
    expect(String(response.headers['set-cookie'])).toMatch(/femme_refresh=;/);
    await expectRejected(a.accessToken);
    await expectRejected(b.accessToken);
    expect((await refresh(app, a.refreshToken)).status).toBe(401);
  });

  it('does not affect other users\' sessions', async () => {
    const one = await account();
    const two = await account();
    const sessionOne = await login(app, one);
    const sessionTwo = await login(app, two);

    await request(server()).delete('/auth/sessions').set(bearer(sessionOne.accessToken)).expect(200);

    await expectAccepted(sessionTwo.accessToken);
  });

  it('leaves no live session when refresh races with sign-out-everywhere', async () => {
    const user = await account();

    for (let round = 0; round < 8; round += 1) {
      const session = await login(app, user, `race-${round}`);

      const [refreshed, revoked] = await Promise.all([
        refresh(app, session.refreshToken),
        request(server()).delete('/auth/sessions').set(bearer(session.accessToken)),
      ]);

      // Either side may win; the outcome must still be "no live session".
      expect([200, 401, 503]).toContain(refreshed.status);
      expect([200, 401, 503]).toContain(revoked.status);

      if (revoked.status !== 200) {
        // The refresh won and invalidated the old access token: sign out again.
        const newAccess = refreshed.body.accessToken as string;
        await request(server()).delete('/auth/sessions').set(bearer(newAccess)).expect(200);
      }

      const live = await prisma.authSession.count({
        where: { userId: user.userId, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } },
      });
      expect(live).toBe(0);

      if (refreshed.status === 200) {
        await expectRejected(refreshed.body.accessToken as string);
      }
    }
  }, 60_000);

  it('records audit events without tokens or session secrets', async () => {
    const user = await account();
    const session = await login(app, user);

    await request(server()).delete('/auth/sessions?keepCurrent=true').set(bearer(session.accessToken)).expect(200);
    await request(server()).post('/auth/logout').set(bearer(session.accessToken)).expect(204);

    const events = await prisma.auditEvent.findMany({
      where: { actorId: user.userId, resourceType: 'AUTH_SESSION' },
      orderBy: { occurredAt: 'asc' },
    });

    // sign-ins are in the audit log since M8.1 stage C (IDN-041)
    expect(events.map((event) => event.action).filter((action) => action !== 'LOGIN')).toEqual(['REVOKE_ACCESS', 'LOGOUT']);
    expect(events.filter((event) => event.action === 'LOGIN').length).toBeGreaterThan(0);
    const serialised = JSON.stringify(events);
    expect(serialised).not.toContain(session.refreshToken);
    expect(serialised).not.toContain(session.accessToken);
  });
});
