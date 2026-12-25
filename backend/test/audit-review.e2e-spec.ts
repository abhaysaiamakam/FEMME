import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * Audit review (GOV-014, SEC-040, ADR-039): bounded search, one meta-audit
 * row per search (also when reading meta-audit), network fields for the
 * security role, and an append-only audit log.
 */
describe('Audit review and integrity (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let security: TestStaff;

  const http = () => request(app.getHttpServer());
  const window = () => ({ from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString() });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    security = await createStaff(app, prisma, [StaffRole.SECURITY], 'auditor');
  });

  afterAll(async () => {
    try {
      // Runs even when a test or beforeAll failed (TD-58).
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  it('finds events by actor and resource, pages with a cursor, and bounds the query', async () => {
    const patient = await createVerifiedAccount(app, prisma);
    const token = (await login(app, patient)).accessToken;
    for (let index = 0; index < 3; index += 1) {
      await http().post('/auth/logout').set({ Authorization: `Bearer ${(await login(app, patient)).accessToken}` }).expect(204);
    }
    await http().get('/auth/sessions').set({ Authorization: `Bearer ${token}` }).expect(200);

    const first = await http().get('/staff/audit-events').query({ ...window(), actorId: patient.userId, limit: 2 }).set(staffBearer(security.token)).expect(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await http()
      .get('/staff/audit-events')
      .query({ ...window(), actorId: patient.userId, limit: 2, cursor: first.body.nextCursor })
      .set(staffBearer(security.token))
      .expect(200);
    expect(second.body.data.length).toBeGreaterThanOrEqual(1);
    const ids = [...first.body.data, ...second.body.data].map((row: { id: string }) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of [...first.body.data, ...second.body.data]) {
      expect(row.actorId).toBe(patient.userId);
    }

    await http().get('/staff/audit-events').query({ from: '2025-01-01T00:00:00Z', to: '2025-12-31T00:00:00Z' }).set(staffBearer(security.token)).expect(400);
    await http().get('/staff/audit-events').query({ ...window(), cursor: 'not-a-cursor' }).set(staffBearer(security.token)).expect(400);
    await http().get('/staff/audit-events').query({ ...window(), limit: 1000 }).set(staffBearer(security.token)).expect(400);
  });

  it('writes exactly one meta-audit row per search, including searches of the meta-audit itself', async () => {
    const auditor = await createStaff(app, prisma, [StaffRole.SECURITY], 'meta');
    const countMeta = () => prisma.auditEvent.count({ where: { staffActorId: auditor.staffId, resourceType: 'AUDIT_LOG' } });

    expect(await countMeta()).toBe(0);
    await http().get('/staff/audit-events').query({ ...window(), resourceType: 'AUDIT_LOG' }).set(staffBearer(auditor.token)).expect(200);
    expect(await countMeta()).toBe(1);

    const metaSearch = await http()
      .get('/staff/audit-events')
      .query({ ...window(), resourceType: 'AUDIT_LOG', staffActorId: auditor.staffId })
      .set(staffBearer(auditor.token))
      .expect(200);
    expect(metaSearch.body.data).toHaveLength(1); // sees the first search, not itself
    expect(await countMeta()).toBe(2);

    const meta = await prisma.auditEvent.findFirstOrThrow({ where: { staffActorId: auditor.staffId, resourceType: 'AUDIT_LOG' }, orderBy: { occurredAt: 'asc' } });
    expect(meta.action).toBe('READ');
    expect(meta.metadata).toMatchObject({ operation: 'audit_search', resultCount: expect.any(Number), filters: { resourceType: 'AUDIT_LOG' } });
  });

  it('returns IP addresses and user agents to the security role', async () => {
    const patient = await createVerifiedAccount(app, prisma);
    const { accessToken } = await login(app, patient);
    await http().post('/auth/lockdown').set({ Authorization: `Bearer ${accessToken}` }).set('User-Agent', `ua-${randomUUID()}`).expect(200);

    const found = await http()
      .get('/staff/audit-events')
      .query({ ...window(), resourceType: 'ACCOUNT', resourceId: patient.userId })
      .set(staffBearer(security.token))
      .expect(200);
    expect(found.body.data[0].userAgent).toMatch(/^ua-/);
    expect(found.body.data[0]).toHaveProperty('ipAddress');
  });

  it('keeps the audit log append-only, while user deletion and the reserved purge still work', async () => {
    const event = await prisma.auditEvent.create({ data: { action: 'READ', resourceType: 'E2E_INTEGRITY', metadata: { n: 1 } } });

    await expectDbError(prisma.auditEvent.update({ where: { id: event.id }, data: { metadata: { n: 2 } } }), /append-only/);
    await expectDbError(prisma.auditEvent.delete({ where: { id: event.id } }), /append-only/);
    await expectDbError(prisma.$executeRaw`UPDATE "AuditEvent" SET "staffActorId" = ${security.staffId} WHERE "id" = ${event.id}`, /append-only/);

    // ON DELETE SET NULL from a user deletion is the one allowed update.
    const patient = await createVerifiedAccount(app, prisma);
    const session = await login(app, patient);
    await http().post('/auth/logout').set({ Authorization: `Bearer ${session.accessToken}` }).expect(204);
    const before = await prisma.auditEvent.count({ where: { actorId: patient.userId } });
    expect(before).toBeGreaterThan(0);
    await prisma.user.delete({ where: { id: patient.userId } });
    expect(await prisma.auditEvent.count({ where: { actorId: patient.userId } })).toBe(0);

    // The retention purge (M2.7) needs its explicit session setting.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('femme.audit_retention_purge', 'on', true)`;
      await tx.auditEvent.delete({ where: { id: event.id } });
    });
    expect(await prisma.auditEvent.count({ where: { id: event.id } })).toBe(0);
  });
});
