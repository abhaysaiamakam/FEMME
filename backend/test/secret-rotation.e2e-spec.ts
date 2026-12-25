import { randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { HealthEventType, StaffRole } from '../src/generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login, refresh } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, staffLogin } from './helpers/staff-flow.js';

/**
 * Rehearsal of the secret-rotation runbook (docs/security/SECRET-ROTATION.md, M6.1 GOV-061). Each test does what the
 * runbook says for one secret: run the application with the old value, change the value, start the application again
 * with the same database, and check exactly what the runbook promises will and will not keep working.
 */
describe('Secret rotation (rehearsal of docs/security/SECRET-ROTATION.md)', () => {
  const saved = { jwt: process.env.JWT_ACCESS_SECRET, staff: process.env.STAFF_JWT_SECRET };
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const restart = async () => {
    await app.close();
    app = await createTestApp();
    prisma = app.get(PrismaService);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterEach(() => {
    process.env.JWT_ACCESS_SECRET = saved.jwt;
    process.env.STAFF_JWT_SECRET = saved.staff;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await removeTestStaff(prisma);
      }
    } finally {
      await app?.close();
    }
  });

  it('JWT_ACCESS_SECRET: every access token stops working at once; signing in again and refreshing both work', async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const session = await login(app, account);
    await request(app.getHttpServer()).get('/auth/sessions').set('Authorization', `Bearer ${session.accessToken}`).expect(200);

    // The same secret signs the page cursors of the timeline: a list she is part-way through...
    for (const day of [1, 2, 3]) {
      await prisma.healthEvent.create({
        data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: account.userId, type: HealthEventType.SYMPTOM, title: `Rotation ${day}`, occurredAt: new Date(Date.UTC(2026, 0, day, 10)) },
      });
    }
    const firstPage = await request(app.getHttpServer()).get('/health/timeline').query({ limit: 1, types: 'HEALTH_EVENT' }).set('Authorization', `Bearer ${session.accessToken}`).expect(200);
    const cursor = firstPage.body.pageInfo.nextCursor as string;
    expect(cursor).toBeTruthy();

    process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64');
    await restart();

    // The old access token is refused...
    await request(app.getHttpServer()).get('/auth/sessions').set('Authorization', `Bearer ${session.accessToken}`).expect(401);
    // ...but the session itself survives: its refresh token (kept in the database, not signed) still gets a new access token.
    const renewed = await refresh(app, session.refreshToken);
    expect(renewed.status).toBe(200);
    await request(app.getHttpServer()).get('/auth/sessions').set('Authorization', `Bearer ${renewed.body.accessToken as string}`).expect(200);
    // And a new sign-in works.
    const again = await login(app, account, 'second-device');
    await request(app.getHttpServer()).get('/auth/sessions').set('Authorization', `Bearer ${again.accessToken}`).expect(200);
    // ...is refused after the change (the client starts the list again), and a fresh list works.
    const stale = await request(app.getHttpServer()).get('/health/timeline').query({ limit: 1, types: 'HEALTH_EVENT', cursor }).set('Authorization', `Bearer ${again.accessToken}`);
    expect(stale.status).toBe(400);
    await request(app.getHttpServer()).get('/health/timeline').query({ limit: 1, types: 'HEALTH_EVENT' }).set('Authorization', `Bearer ${again.accessToken}`).expect(200);
  }, 120_000);

  it('STAFF_JWT_SECRET: every staff token stops working; staff sign in again with password and second factor', async () => {
    const staff = await createStaff(app, prisma, [StaffRole.ADMIN], 'rotation');
    await request(app.getHttpServer()).get('/staff/auth/me').set(staffBearer(staff.token)).expect(200);

    process.env.STAFF_JWT_SECRET = randomBytes(48).toString('base64');
    await restart();

    await request(app.getHttpServer()).get('/staff/auth/me').set(staffBearer(staff.token)).expect(401);
    const fresh = await staffLogin(app, prisma, staff);
    await request(app.getHttpServer()).get('/staff/auth/me').set(staffBearer(fresh)).expect(200);
  }, 120_000);

  it('a patient token is not accepted as a staff token, and the secrets are not interchangeable', async () => {
    const account = await createVerifiedAccount(app, prisma);
    const session = await login(app, account);
    await request(app.getHttpServer()).get('/staff/auth/me').set(staffBearer(session.accessToken)).expect(401);
  }, 60_000);
});
