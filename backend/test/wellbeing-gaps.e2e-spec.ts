import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, waitForVerificationEmail } from './helpers/mailpit.js';
import { createTestAccount, type TestAccount } from './helpers/test-account.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

/** M10.1 stage E: behaviour the mutation checks showed no test was holding. Synthetic data only. */
describe('M10.1 gaps PostgreSQL E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let doctor: TestUser;
  const accounts: TestAccount[] = [];

  async function createVerifiedUser(label: string): Promise<TestUser> {
    const account = createTestAccount();
    accounts.push(account);

    const registrationStartedAt = new Date();

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(account)
      .expect(201);

    const email = await waitForVerificationEmail(
      account.email,
      registrationStartedAt,
    );

    const verificationToken = extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('User-Agent', `FEMME-Gaps-${label}`)
      .send(account)
      .expect(200);

    const accessToken = loginResponse.body.accessToken;

    expect(accessToken).toEqual(expect.any(String));

    const user = await prisma.user.findUnique({
      where: { email: account.email },
      select: { id: true, email: true },
    });

    expect(user).not.toBeNull();

    return {
      id: user!.id,
      email: user!.email,
      accessToken,
    };
  }

  const server = () => request(app.getHttpServer());
  const as = (user: TestUser) => ({ Authorization: `Bearer ${user.accessToken}` });
  const post = (path: string, body: object, user = owner) => server().post(path).set(as(user)).send(body);
  const patch = (path: string, body: object, user = owner) => server().patch(path).set(as(user)).send(body);
  const get = (path: string, user = owner) => server().get(path).set(as(user));

  const AT = '2026-03-01T10:00:00.000Z';
  const LATER = '2026-03-02T11:00:00.000Z';
  const KINDS = [
    { path: '/health/sleep', route: 'sleep', date: 'started', type: 'SLEEP', base: { startedAt: AT, quality: 'GOOD' }, vague: true },
    { path: '/health/activities', route: 'activities', date: 'started', type: 'ACTIVITY', base: { name: 'Walking', startedAt: AT }, vague: true },
    { path: '/health/food', route: 'food', date: 'occurred', type: 'FOOD', base: { mealType: 'LUNCH', description: 'x', occurredAt: AT }, vague: true },
    { path: '/health/hydration', route: 'hydration', date: 'occurred', type: 'HYDRATION', base: { amount: 1, unit: 'L', occurredAt: AT }, vague: true },
    { path: '/health/check-ins', route: 'check-ins', date: 'occurred', type: 'CHECK_IN', base: { kind: 'MOOD', rating: 3, occurredAt: AT }, vague: false },
    { path: '/health/journal', route: 'journal', date: 'occurred', type: 'JOURNAL', base: { content: 'x', occurredAt: AT }, vague: false },
  ] as const;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    const userId = { in: [owner.id, doctor.id] };
    for (const model of ['sleepEntry', 'activityEntry', 'foodEntry', 'hydrationEntry', 'wellbeingCheckIn', 'journalEntry', 'symptomEntry'] as const) {
      await (prisma[model] as unknown as { deleteMany(args: unknown): Promise<unknown> }).deleteMany({ where: { userId } });
    }
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: accounts.map((account) => account.email) } } });
    } finally {
      await app?.close();
    }
  });

  const editedFields = async (resourceId: string) => {
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { resourceId, action: 'UPDATE' } });
    return (event.metadata as { changedFields: string[] }).changedFields;
  };

  describe.each(KINDS)('$route', (kind) => {
    const make = async (user: TestUser = owner) => (await post(kind.path, kind.base, user).expect(201)).body;

    it('lets her correct the date, recording that field as changed', async () => {
      const entry = await make();
      const updated = (await patch(`${kind.path}/${entry.id}`, { [`${kind.date}At`]: LATER }).expect(200)).body;
      expect(updated[`${kind.date}At`]).toBe(LATER);
      expect(updated.revision).toBe(2);
      const revision = await prisma.recordRevision.findFirstOrThrow({ where: { recordId: entry.id } });
      expect(revision.changedFields).toContain(`${kind.date}At`);
    });

    it('refuses an empty edit, and answers 404 for an entry that does not exist', async () => {
      const entry = await make();
      await patch(`${kind.path}/${entry.id}`, {}).expect(400);
      await patch(`${kind.path}/${entry.id}`, { expectedRevision: 1 }).expect(400);
      await patch(`${kind.path}/missing`, { [`${kind.date}At`]: LATER }).expect(404);
      await server().delete(`${kind.path}/missing`).set(as(owner)).expect(404);
    });

    it('creates once per retry key', async () => {
      const key = randomUUID();
      const first = await post(kind.path, kind.base).set('Idempotency-Key', key).expect(201);
      const again = await post(kind.path, kind.base).set('Idempotency-Key', key).expect(201);
      expect(again.body.id).toBe(first.body.id);
      expect((await get(kind.path).expect(200)).body.data).toHaveLength(1);
    });

    it('pages only her own entries and says when there are no more', async () => {
      const byText = (a: string, b: string) => a.localeCompare(b);
      const mine = [await make(), await make()].map((entry) => entry.id as string).sort(byText);
      await make(doctor);
      await make(doctor);
      const first = (await get(`${kind.path}?limit=1`).expect(200)).body;
      const second = (await get(`${kind.path}?limit=1&cursor=${first.nextCursor}`).expect(200)).body;
      expect([...first.data, ...second.data].map((row: { id: string }) => row.id).sort(byText)).toEqual(mine);
      expect(second.nextCursor).toBeNull();
      expect((await get(`${kind.path}?limit=2`).expect(200)).body).toMatchObject({ nextCursor: null });
    });

    it('is on her timeline only, with a day shown as a day', async () => {
      const mine = (await post(kind.path, { ...kind.base, [`${kind.date}At`]: undefined, [`${kind.date}On`]: { value: '2026-03-04', precision: 'DAY' } }).expect(201)).body;
      await make(doctor);
      const items = (await get(`/health/timeline?types=${kind.type}`).expect(200)).body.data;
      expect(items.map((item: { provenance: { sourceId: string } }) => item.provenance.sourceId)).toEqual([mine.id]);
      expect(items[0]).toMatchObject({ datePrecision: 'DAY', occurredAt: null, date: { value: '2026-03-04', precision: 'DAY' } });
    });
  });

  it('keeps the chosen term when the same name is sent again', async () => {
    const entry = (await post('/health/activities', { name: 'walked the dog', termCode: 'WALKING', startedAt: AT }).expect(201)).body;
    const same = (await patch(`/health/activities/${entry.id}`, { name: 'walked the dog' }).expect(200)).body;
    expect(same).toMatchObject({ termCode: 'WALKING', revision: 1 });
  });

  it('refuses to make a journal date vaguer than a day by editing', async () => {
    const entry = (await post('/health/journal', { content: 'x', occurredAt: AT }).expect(201)).body;
    await patch(`/health/journal/${entry.id}`, { occurredOn: { value: '2026-03', precision: 'MONTH' } }).expect(400);
  });

  it('records a change of pain places as that field only', async () => {
    const entry = (await post('/health/symptoms', { name: 'Pain', startedAt: AT, painLocations: ['HEAD'] }).expect(201)).body;
    const updated = (await patch(`/health/symptoms/${entry.id}`, { painLocations: ['PELVIS', 'LEGS'] }).expect(200)).body;
    expect(updated).toMatchObject({ painLocations: ['PELVIS', 'LEGS'], revision: 2 });
    const revision = await prisma.recordRevision.findFirstOrThrow({ where: { recordId: entry.id } });
    expect(revision.changedFields).toEqual(['painLocations']);
    // The audit names the field she changed, never a derived one.
    expect(await editedFields(entry.id)).toEqual(['painLocations']);
  });

  it('does not list food groups as edited when the same ones are sent again with another change', async () => {
    const entry = (await post('/health/food', { mealType: 'LUNCH', description: 'x', categories: ['GRAINS'], occurredAt: AT }).expect(201)).body;
    await patch(`/health/food/${entry.id}`, { description: 'y', categories: ['GRAINS'] }).expect(200);
    expect(await editedFields(entry.id)).toEqual(['description']);
  });

  it('does not revise a symptom from before pain was recorded when an empty list of places is sent', async () => {
    const row = await prisma.symptomEntry.create({ data: { userId: owner.id, name: 'Old', startedAt: new Date(AT), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    await prisma.$executeRaw`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture"`;
    await prisma.$executeRaw`UPDATE "SymptomEntry" SET "painLocations" = NULL WHERE "id" = ${row.id}`;
    await prisma.$executeRaw`ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture"`;
    const same = (await patch(`/health/symptoms/${row.id}`, { painLocations: [] }).expect(200)).body;
    expect(same.revision).toBe(1);
  });

  it('judges an edit against the entry as it is after a change that was still committing', async () => {
    const entry = (await post('/health/sleep', { startedAt: AT, endedAt: '2026-03-01T18:00:00.000Z' }).expect(201)).body;
    let pending: Promise<{ status: number }> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: owner.id, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
        // Another edit shortens the night to one hour and has not committed yet.
        await tx.sleepEntry.update({ where: { id: entry.id }, data: { endedAt: new Date('2026-03-01T11:00:00.000Z') } });
        // Seven hours fits the old night, not the new one.
        pending = patch(`/health/sleep/${entry.id}`, { durationMinutes: 420 }).then((response) => response);
        await new Promise((resolve) => setTimeout(resolve, 700));
      },
      { timeout: 10_000 },
    );
    expect((await pending!).status).toBe(400);
    expect((await prisma.sleepEntry.findUniqueOrThrow({ where: { id: entry.id } })).durationMinutes).toBeNull();
  });
});
