import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { SharePermissionStatus } from '../src/generated/prisma/client.js';
import { PERMISSION_SCOPES } from '../src/modules/access-control/constants/permission-scopes.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, waitForVerificationEmail } from './helpers/mailpit.js';
import { createTestAccount, type TestAccount } from './helpers/test-account.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

/** M10.1 stage D: check-ins, the private journal and pain on symptoms. Synthetic data only. */
describe('Check-ins, journal and pain PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Wellbeing-${label}`)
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

  const mood = { kind: 'MOOD', rating: 2, occurredOn: { value: '2026-03-01', precision: 'DAY' } };
  const diary = { content: 'journal-secret-marker: a hard day', occurredOn: { value: '2026-03-01', precision: 'DAY' } };
  const ache = { name: 'Pain', startedAt: '2026-03-01T10:00:00.000Z', painScore: 6, painLocations: ['LOWER_ABDOMEN', 'LOWER_BACK'] };

  const share = (scopes: string[]) =>
    prisma.sharePermission.create({
      data: { ownerId: owner.id, recipientId: doctor.id, scopes, purposeKey: 'CLINICAL_CARE', purposeDescription: 'Patient-authorized E2E clinical care', status: SharePermissionStatus.ACTIVE, grantedAt: new Date(), acceptedAt: new Date() },
    });

  const counts = async () => ({
    checkIns: await prisma.wellbeingCheckIn.count({ where: { userId: owner.id } }),
    journal: await prisma.journalEntry.count({ where: { userId: owner.id } }),
    symptoms: await prisma.symptomEntry.count({ where: { userId: owner.id } }),
  });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    const userId = { in: [owner.id, doctor.id] };
    await prisma.wellbeingCheckIn.deleteMany({ where: { userId } });
    await prisma.journalEntry.deleteMany({ where: { userId } });
    await prisma.symptomEntry.deleteMany({ where: { userId } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: userId } });
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: accounts.map((account) => account.email) } } });
    } finally {
      await app?.close();
    }
  });

  describe('check-ins', () => {
    it('records her rating or stress level as chosen, with nothing derived from it', async () => {
      const entry = (await post('/health/check-ins', { ...mood, note: 'private-note' }).expect(201)).body;
      expect(entry).toMatchObject({ kind: 'MOOD', rating: 2, stressLevel: null, provenance: { inputChannel: 'FORM' } });
      expect(Object.keys(entry).filter((key) => /score|risk|trend|advice|average|flag|alert/i.test(key))).toEqual([]);
      const stress = (await post('/health/check-ins/quick', { kind: 'STRESS', stressLevel: 'HIGH', occurredAt: '2026-03-01T12:00:00.000Z' }).expect(201)).body;
      expect(stress).toMatchObject({ stressLevel: 'HIGH', rating: null, provenance: { inputChannel: 'QUICK_LOG' } });
      // Several check-ins a day are all kept.
      await post('/health/check-ins', { ...mood, rating: 5 }).expect(201);
      expect((await counts()).checkIns).toBe(3);
      const audit = await prisma.auditEvent.findMany({ where: { resourceId: entry.id } });
      expect(JSON.stringify(audit)).not.toMatch(/private-note|MOOD/);
    });

    it('refuses a rating outside its scale, a mismatched kind or a vaguer date, writing nothing', async () => {
      const day = mood.occurredOn;
      const refused: object[] = [
        { ...mood, rating: 0 },
        { ...mood, rating: 6 },
        { ...mood, rating: 2.5 },
        { ...mood, rating: '3' },
        { kind: 'MOOD', occurredOn: day },
        { ...mood, stressLevel: 'LOW' },
        { kind: 'STRESS', rating: 3, occurredOn: day },
        { kind: 'STRESS', occurredOn: day },
        { kind: 'ANXIETY', rating: 3, occurredOn: day },
        { kind: 'MOOD', rating: 3 },
        { ...mood, occurredOn: { value: '2026-03', precision: 'MONTH' } },
        { ...mood, occurredOn: { value: '2026', precision: 'YEAR' } },
        { ...mood, occurredOn: { value: null, precision: 'UNKNOWN' } },
        { ...mood, severity: 'SEVERE' },
        { ...mood, userId: doctor.id },
      ];
      for (const body of refused) expect((await post('/health/check-ins', body)).status, JSON.stringify(body)).toBe(400);
      expect((await counts()).checkIns).toBe(0);
    });

    it('judges an edit by the check-in as it would be afterwards, and keeps history', async () => {
      const entry = (await post('/health/check-ins', mood).expect(201)).body;
      const path = `/health/check-ins/${entry.id}`;
      await patch(path, { kind: 'STRESS' }).expect(400);
      await patch(path, { stressLevel: 'LOW' }).expect(400);
      await patch(path, { occurredOn: { value: '2026-03', precision: 'MONTH' } }).expect(400);
      const changed = await patch(path, { kind: 'STRESS', rating: null, stressLevel: 'LOW' }).expect(200);
      expect(changed.body).toMatchObject({ kind: 'STRESS', rating: null, stressLevel: 'LOW', revision: 2 });
      await get(`/health/records/check-ins/${entry.id}/revisions`).expect(200);
    });

    it('is shared only through WELLBEING: sharing diet, sleep or symptoms never shows mood', async () => {
      const id = (await post('/health/check-ins', mood).expect(201)).body.id;
      const reads = async () => [
        (await get(`/health/check-ins/${id}`, doctor)).status,
        (await get(`/health/check-ins/shared/${owner.id}`, doctor)).status,
        (await get(`/health/records/check-ins/${id}/revisions`, doctor)).status,
      ];
      const others = Object.keys(PERMISSION_SCOPES).filter((scope) => scope !== 'WELLBEING');
      await share(others);
      expect(await reads()).toEqual([404, 403, 404]);
      await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
      await share(['WELLBEING']);
      expect(await reads()).toEqual([200, 200, 200]);
      await patch(`/health/check-ins/${id}`, { rating: 5 }, doctor).expect(404);
      await server().delete(`/health/check-ins/${id}`).set(as(doctor)).expect(404);
    });
  });

  describe('private journal', () => {
    it('keeps her words exactly and never repeats them in the audit trail', async () => {
      const content = '  First line\n\n  second line, indented  ';
      const entry = (await post('/health/journal', { ...diary, content }).expect(201)).body;
      expect(entry.content).toBe(content);
      await post('/health/journal', diary).expect(201);
      await patch(`/health/journal/${entry.id}`, { content: 'journal-secret-marker rewritten' }).expect(200);
      expect(JSON.stringify(await prisma.auditEvent.findMany({ where: { actorId: owner.id } }))).not.toContain('journal-secret-marker');
      const history = await get(`/health/records/journal/${entry.id}/revisions`).expect(200);
      expect(JSON.stringify(history.body)).toContain('second line');
    });

    it('cannot be reached by anyone else, whatever is shared', async () => {
      const id = (await post('/health/journal', diary).expect(201)).body.id;
      // Every registered scope at once, WELLBEING included.
      await share(Object.keys(PERMISSION_SCOPES));
      await get(`/health/journal/${id}`, doctor).expect(404);
      await get(`/health/records/journal/${id}/revisions`, doctor).expect(404);
      await patch(`/health/journal/${id}`, { content: 'x' }, doctor).expect(404);
      await server().delete(`/health/journal/${id}`).set(as(doctor)).expect(404);
      // There is no shared journal route at all, and their own list and timeline hold nothing of hers.
      await get(`/health/journal/shared/${owner.id}`, doctor).expect(404);
      expect((await get('/health/journal', doctor).expect(200)).body.data).toEqual([]);
      expect((await get('/health/timeline?types=JOURNAL', doctor).expect(200)).body.data).toEqual([]);
      await server().get(`/health/journal/${id}`).expect(401);
      await get(`/health/journal?cursor=${id}`, doctor).expect(400);
      expect((await get(`/health/journal/${id}`).expect(200)).body).toMatchObject({ content: diary.content, revision: 1 });
    });

    it('cannot be named as the input of a finding: the database refuses', async () => {
      const rows = await prisma.$queryRaw<Array<{ listed: boolean }>>`
        SELECT 'JournalEntry' = ANY ("femme_finding_revisioned_tables"() || "femme_finding_unrevisioned_tables"()) AS "listed"`;
      expect(rows).toEqual([{ listed: false }]);
      await expect(prisma.$queryRaw`SELECT "femme_finding_table_fingerprint"(${owner.id}, 'JournalEntry')::text`).rejects.toThrow(/Not a finding-input table/);
    });

    it('refuses an empty or oversized entry and a vague date, and creates once per retry key', async () => {
      for (const body of [{ ...diary, content: '' }, { ...diary, content: ' \n ' }, { ...diary, content: 'x'.repeat(10001) }, { ...diary, content: 'a\u0000' }, { content: 'x' }, { ...diary, occurredOn: { value: '2026', precision: 'YEAR' } }, { ...diary, shareWith: doctor.id }]) {
        expect((await post('/health/journal', body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
      }
      expect((await counts()).journal).toBe(0);
      const key = randomUUID();
      const first = await post('/health/journal', diary).set('Idempotency-Key', key).expect(201);
      const again = await post('/health/journal', diary).set('Idempotency-Key', key).expect(201);
      expect(again.body.id).toBe(first.body.id);
      expect((await counts()).journal).toBe(1);
      await server().delete(`/health/journal/${first.body.id}`).set(as(owner)).expect(200);
      expect(await prisma.recordRevision.count({ where: { recordId: first.body.id } })).toBe(0);
    });
  });

  describe('pain on the symptom record', () => {
    it('records pain and places on the one symptom record, also in one quick request', async () => {
      const entry = (await post('/health/symptoms/quick', ache).expect(201)).body;
      expect(entry).toMatchObject({ painScore: 6, painLocations: ['LOWER_ABDOMEN', 'LOWER_BACK'], painLocationsVersion: 3 /* pain-location v3, W14 body map */, provenance: { inputChannel: 'QUICK_LOG' } });
      const exact = (await post('/health/symptoms', { ...ache, painLocations: ['TEMPLE_LEFT', 'LOWER_BACK_MIDDLE'] }).expect(201)).body;
      expect(exact.painLocations).toEqual(['TEMPLE_LEFT', 'LOWER_BACK_MIDDLE']); // the areas of the body map, kept exactly as she chose them
      const none = (await post('/health/symptoms', { name: 'Nausea', startedAt: ache.startedAt }).expect(201)).body;
      expect(none).toMatchObject({ painScore: null, painLocations: [], painLocationsVersion: null, provenance: { inputChannel: 'FORM' } });
      const zero = (await post('/health/symptoms', { ...ache, painScore: 0, painLocations: null }).expect(201)).body;
      expect(zero.painScore).toBe(0);

      const key = randomUUID();
      const first = await post('/health/symptoms/quick', ache).set('Idempotency-Key', key).expect(201);
      expect((await post('/health/symptoms/quick', ache).set('Idempotency-Key', key).expect(201)).body.id).toBe(first.body.id);
    });

    it('refuses a score off the scale or a place not on the list, writing nothing', async () => {
      for (const extra of [{ painScore: -1 }, { painScore: 11 }, { painScore: 5.5 }, { painScore: '5' }, { painLocations: ['ELBOW_X'] }, { painLocations: ['HEAD', 'HEAD'] }, { painLocations: 'HEAD' }]) {
        for (const path of ['/health/symptoms', '/health/symptoms/quick']) expect((await post(path, { ...ache, ...extra })).status, JSON.stringify(extra)).toBe(400);
      }
      expect((await counts()).symptoms).toBe(0);
    });

    it('keeps history of a pain change, is shared with symptoms, and shows on her timeline', async () => {
      const entry = (await post('/health/symptoms', ache).expect(201)).body;
      const path = `/health/symptoms/${entry.id}`;
      expect((await patch(path, { painLocations: ['LOWER_ABDOMEN', 'LOWER_BACK'] }).expect(200)).body.revision).toBe(1);
      expect((await patch(path, { painScore: 3 }).expect(200)).body).toMatchObject({ painScore: 3, revision: 2 });
      const revision = await prisma.recordRevision.findFirstOrThrow({ where: { recordId: entry.id } });
      expect(revision.changedFields).toEqual(['painScore']);
      expect(revision.snapshot).toMatchObject({ painScore: 6 });

      await share(['SYMPTOMS']);
      expect((await get(path, doctor).expect(200)).body.painScore).toBe(3);

      const item = (await get('/health/timeline?types=SYMPTOM').expect(200)).body.data[0];
      expect(item.summary).toBe('pain 3/10');
    });
  });

  describe('plain time fields (found by the stage E probe)', () => {
    it('never turn a year, a bare day, a time without offset or an impossible day into an exact instant', async () => {
      const kinds: Array<[string, string, object]> = [
        ['/health/sleep', 'startedAt', { quality: 'GOOD' }],
        ['/health/activities', 'startedAt', { name: 'Walking' }],
        ['/health/food', 'occurredAt', { mealType: 'LUNCH', description: 'x' }],
        ['/health/hydration', 'occurredAt', { amount: 1, unit: 'L' }],
        ['/health/check-ins', 'occurredAt', { kind: 'MOOD', rating: 3 }],
        ['/health/journal', 'occurredAt', { content: 'x' }],
      ];
      for (const [path, field, base] of kinds) {
        for (const value of ['2026', '2026-03', '2026-03-01', '2026-03-01T10:00', '2026-02-30T10:00:00Z', '2026-001']) {
          expect((await post(path, { ...base, [field]: value })).status, `${path} ${value}`).toBe(400);
        }
        const entry = (await post(path, { ...base, [field]: '2026-03-01T10:00:00+05:30' }).expect(201)).body;
        expect(entry[field]).toBe('2026-03-01T04:30:00.000Z');
        await patch(`${path}/${entry.id}`, { [field]: '2026-03' }).expect(400);
      }
      await post('/health/sleep', { startedAt: '2026-03-01T10:00:00Z', endedAt: '2026-03-02' }).expect(400);
    });
  });

  describe('timeline', () => {
    it('shows each check-in and journal entry once, without notes or journal words', async () => {
      const checkIn = (await post('/health/check-ins', { ...mood, note: 'private-note' }).expect(201)).body;
      const stress = (await post('/health/check-ins', { kind: 'STRESS', stressLevel: 'HIGH', occurredAt: '2026-02-28T12:00:00.000Z' }).expect(201)).body;
      const entry = (await post('/health/journal', { ...diary, occurredOn: { value: '2026-02-27', precision: 'DAY' } }).expect(201)).body;

      const response = await get('/health/timeline?types=CHECK_IN,JOURNAL').expect(200);
      expect(response.body.data.map((item: { id: string; title: string; summary: string | null }) => [item.id, item.title, item.summary])).toEqual([
        [`CHECK_IN:${checkIn.id}`, 'Mood', '2 of 5'],
        [`CHECK_IN:${stress.id}`, 'Stress', 'HIGH'],
        [`JOURNAL:${entry.id}`, 'Journal entry', null],
      ]);
      expect(JSON.stringify(response.body)).not.toMatch(/private-note|journal-secret-marker/);
    });
  });
});
