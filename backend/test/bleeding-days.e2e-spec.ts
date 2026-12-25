import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { BleedingDaysService } from '../src/modules/bleeding-days/bleeding-days.service.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { PERMISSION_SCOPES } from '../src/modules/access-control/constants/permission-scopes.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M7.4 stage C: optional bleeding intensity per day (REP-005, DD-013). Synthetic data only. */
describe('daily bleeding (e2e, M7.4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const woman = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const headers = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
    const server = () => request(app.getHttpServer());
    return {
      id: account.userId,
      post: (path: string, body: object) => server().post(path).set(headers).send(body),
      get: (path: string) => server().get(path).set(headers),
      patch: (path: string, body: object) => server().patch(path).set(headers).send(body),
      remove: (path: string) => server().delete(path).set(headers),
    };
  };
  type Woman = Awaited<ReturnType<typeof woman>>;
  const record = async (her: Woman, day: string, intensity = 'MEDIUM') => (await her.post('/health/bleeding-days', { day, intensity }).expect(201)).body;
  const count = (userId: string) => prisma.bleedingDay.count({ where: { userId } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('records a day with one of the four levels, as her own entry', async () => {
    const her = await woman();
    for (const [index, intensity] of ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'].entries()) {
      expect(await record(her, `2026-03-0${index + 1}`, intensity)).toMatchObject({ day: `2026-03-0${index + 1}`, intensity, revision: 1, provenance: { informationClass: 'USER_REPORTED', inputChannel: 'FORM' } });
    }
    const audit = await prisma.auditEvent.findMany({ where: { actorId: her.id, resourceType: 'BLEEDING_DAY' } });
    expect(JSON.stringify(audit)).not.toMatch(/HEAVY|2026-03/);
  });

  it('has no field for products or volume, and refuses what is malformed or in the future, writing nothing', async () => {
    const her = await woman();
    const tomorrowEverywhere = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const base = { day: '2026-03-01', intensity: 'LIGHT' };
    for (const body of [
      { ...base, pads: 4 }, { ...base, tampons: 2 }, { ...base, volumeMl: 30 }, { ...base, note: 'x' }, { ...base, userId: her.id }, { ...base, source: 'CLINICIAN_ENTERED' },
      { ...base, intensity: 'FLOODING' }, { ...base, intensity: null }, { day: base.day }, { intensity: 'LIGHT' },
      { ...base, day: '2026-02-30' }, { ...base, day: '2026-3-1' }, { ...base, day: '2026-03' }, { ...base, day: '2026-03-01T10:00:00Z' }, { ...base, day: '1899-12-31' }, { ...base, day: tomorrowEverywhere },
    ]) {
      expect((await her.post('/health/bleeding-days', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await count(her.id)).toBe(0);
  });

  it('accepts a day that has already begun somewhere on Earth, and no later one', async () => {
    const her = await woman();
    const service = app.get(BleedingDaysService) as unknown as { now(): Date };
    // 11:00 UTC on 1 March: it is already 2 March at UTC+14
    const clock = vi.spyOn(service, 'now').mockReturnValue(new Date('2026-03-01T11:00:00Z'));
    try {
      await record(her, '2026-03-02');
      await her.post('/health/bleeding-days', { day: '2026-03-03', intensity: 'LIGHT' }).expect(400);
    } finally {
      clock.mockRestore();
    }
  });

  it('judges an edit against the entry as it is after a change that was still committing', async () => {
    const her = await woman();
    const entry = await record(her, '2026-03-01', 'LIGHT');
    let pending: Promise<{ status: number }> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
        await tx.bleedingDay.update({ where: { id: entry.id }, data: { intensity: 'MEDIUM' } });
        // This edit was made against revision 1, which is about to stop being current.
        pending = her.patch(`/health/bleeding-days/${entry.id}`, { intensity: 'HEAVY', expectedRevision: 1 }).then((response) => response);
        await new Promise((resolve) => setTimeout(resolve, 700));
      },
      { timeout: 10_000 },
    );
    expect((await pending!).status).toBe(409);
    expect((await prisma.bleedingDay.findUniqueOrThrow({ where: { id: entry.id } })).intensity).toBe('MEDIUM');
  });

  it('keeps at most one entry per day, creates once per retry key, and does not mix women', async () => {
    const her = await woman();
    const other = await woman();
    await record(her, '2026-03-01');
    await record(other, '2026-03-01');
    await her.post('/health/bleeding-days', { day: '2026-03-01', intensity: 'HEAVY' }).expect(409);

    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 4 }, () => her.post('/health/bleeding-days', { day: '2026-03-02', intensity: 'LIGHT' }).set('Idempotency-Key', key)));
    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);

    const parallel = await Promise.all(Array.from({ length: 4 }, () => her.post('/health/bleeding-days', { day: '2026-03-03', intensity: 'LIGHT' })));
    expect(parallel.map((response) => response.status).sort((a, b) => a - b)).toEqual([201, 409, 409, 409]);
    expect(await count(her.id)).toBe(3);
  });

  it('edits with history, refuses a move onto a recorded day, and deletes with its history', async () => {
    const her = await woman();
    const first = await record(her, '2026-03-01', 'LIGHT');
    await record(her, '2026-03-02');
    const path = `/health/bleeding-days/${first.id}`;
    await her.patch(path, {}).expect(400);
    await her.patch(path, { day: '2026-03-02' }).expect(409);
    expect((await her.patch(path, { intensity: 'HEAVY', day: '2026-02-28' }).expect(200)).body).toMatchObject({ day: '2026-02-28', intensity: 'HEAVY', revision: 2 });
    expect(JSON.stringify((await her.get(`/health/records/bleeding-days/${first.id}/revisions`).expect(200)).body)).toContain('LIGHT');
    await her.remove(path).expect(200);
    await her.get(path).expect(404);
    await her.patch(path, { intensity: 'LIGHT' }).expect(404);
    expect(await prisma.recordRevision.count({ where: { recordId: first.id } })).toBe(0);
  });

  it('pages newest first with the day as the cursor', async () => {
    const her = await woman();
    for (const day of ['2026-03-02', '2026-03-05', '2026-03-01']) await record(her, day);
    const first = (await her.get('/health/bleeding-days?limit=2').expect(200)).body;
    expect(first.data.map((row: { day: string }) => row.day)).toEqual(['2026-03-05', '2026-03-02']);
    const second = (await her.get(`/health/bleeding-days?limit=2&before=${first.nextBefore}`).expect(200)).body;
    expect([second.data.map((row: { day: string }) => row.day), second.nextBefore]).toEqual([['2026-03-01'], null]);
    await her.get('/health/bleeding-days?before=yesterday').expect(400);
  });

  it('is read by another account only through a REPRODUCTIVE_HEALTH share, and never written', async () => {
    const her = await woman();
    const clinician = await woman();
    const entry = await record(her, '2026-03-01');
    const reads = async () => [
      (await clinician.get(`/health/bleeding-days/${entry.id}`)).status,
      (await clinician.get(`/health/bleeding-days/shared/${her.id}`)).status,
      (await clinician.get(`/health/records/bleeding-days/${entry.id}/revisions`)).status,
    ];
    const share = (scopes: string[]) =>
      prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: clinician.id, scopes, purposeKey: 'CLINICAL_CARE', purposeDescription: 'E2E', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });
    await share(Object.keys(PERMISSION_SCOPES).filter((scope) => scope !== 'REPRODUCTIVE_HEALTH'));
    expect(await reads()).toEqual([404, 403, 404]);
    await prisma.sharePermission.deleteMany({ where: { ownerId: her.id } });
    await share(['REPRODUCTIVE_HEALTH']);
    expect(await reads()).toEqual([200, 200, 200]);
    await clinician.patch(`/health/bleeding-days/${entry.id}`, { intensity: 'HEAVY' }).expect(404);
    await clinician.remove(`/health/bleeding-days/${entry.id}`).expect(404);
  });

  it('shows in calendar and timeline without making or changing a period or a cycle day', async () => {
    const her = await woman();
    const period = (await her.post('/health/cycles', { periodStart: '2026-02-01', periodEnd: '2026-02-04' }).expect(201)).body;
    const calendar = async () => (await her.get('/health/calendar?from=2026-02-01&to=2026-02-20&asOf=2026-02-20').expect(200)).body.days as Array<{ date: string; recorded: Array<Record<string, unknown>>; phase: unknown; cycleDay: unknown }>;
    const before = await calendar();
    // heavy bleeding outside the recorded period
    const entry = await record(her, '2026-02-12', 'HEAVY');
    const after = await calendar();

    expect(after.find((item) => item.date === '2026-02-12')!.recorded).toEqual([{ kind: 'RECORDED', labelCode: 'RECORDED_BLEEDING', recordId: entry.id, intensity: 'HEAVY' }]);
    expect(after.map((item) => [item.date, item.phase, item.cycleDay])).toEqual(before.map((item) => [item.date, item.phase, item.cycleDay]));
    expect(await prisma.cycleRecord.findMany({ where: { userId: her.id }, select: { id: true, revision: true } })).toEqual([{ id: period.id, revision: 1 }]);

    const items = (await her.get('/health/timeline?types=BLEEDING_DAY').expect(200)).body.data;
    expect(items.map((item: { title: string; summary: string; datePrecision: string; provenance: { sourceId: string } }) => [item.provenance.sourceId, item.title, item.summary, item.datePrecision])).toEqual([[entry.id, 'Bleeding recorded', 'HEAVY', 'DAY']]);
    const stranger = await woman();
    expect((await stranger.get('/health/timeline?types=BLEEDING_DAY').expect(200)).body.data).toEqual([]);
    expect((await stranger.get('/health/calendar?from=2026-02-01&to=2026-02-20').expect(200)).body.days.flatMap((item: { recorded: unknown[] }) => item.recorded)).toEqual([]);
  });

  it('changes no analysis: nothing goes stale, nothing is requested, and the database refuses it as an input', async () => {
    const her = await woman();
    // A woman with cycle history, so that a change to an analysed table would leave a trace.
    await her.post('/health/cycles', { periodStart: '2026-01-01', periodEnd: '2026-01-04' }).expect(201);
    const outbox = () => prisma.outboxEvent.count();
    const stale = () => prisma.finding.count({ where: { userId: her.id, status: 'STALE' } });
    const before = [await outbox(), await stale()];
    const entry = await record(her, '2026-03-01');
    await her.patch(`/health/bleeding-days/${entry.id}`, { intensity: 'HEAVY' }).expect(200);
    await her.remove(`/health/bleeding-days/${entry.id}`).expect(200);
    expect([await outbox(), await stale()]).toEqual(before);

    const listed = await prisma.$queryRaw<Array<{ listed: boolean }>>`SELECT 'BleedingDay' = ANY ("femme_finding_revisioned_tables"() || "femme_finding_unrevisioned_tables"()) AS "listed"`;
    expect(listed).toEqual([{ listed: false }]);
    const triggers = await prisma.$queryRaw<Array<{ name: string }>>`SELECT tgname AS "name" FROM pg_trigger WHERE tgrelid = '"BleedingDay"'::regclass AND NOT tgisinternal ORDER BY 1`;
    expect(triggers.map((row) => row.name)).toEqual(['BleedingDay_provenance_guard', 'BleedingDay_revision_capture', 'BleedingDay_revision_cleanup', 'BleedingDay_safety_notice_cleanup']);
  });
});
