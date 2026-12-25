import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { SharePermissionStatus } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { extractVerificationToken, waitForVerificationEmail } from './helpers/mailpit.js';
import { createTestAccount, type TestAccount } from './helpers/test-account.js';

interface TestUser {
  id: string;
  email: string;
  accessToken: string;
}

/** M10.1 stage B: sleep and activity logs. Synthetic data only. */
describe('Sleep and activity PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Sleep-Activity-${label}`)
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

  const night = { startedAt: '2026-03-01T22:00:00.000Z', endedAt: '2026-03-02T06:00:00.000Z' };
  const walk = { name: 'Walking', startedAt: '2026-03-01T07:00:00.000Z', durationMinutes: 30 };

  const counts = async () => ({
    sleep: await prisma.sleepEntry.count({ where: { userId: owner.id } }),
    activity: await prisma.activityEntry.count({ where: { userId: owner.id } }),
    revisions: await prisma.recordRevision.count({ where: { userId: owner.id } }),
  });

  const share = (scopes: string[], overrides: { status?: SharePermissionStatus; purposeKey?: string } = {}) =>
    prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: doctor.id,
        scopes,
        purposeKey: overrides.purposeKey ?? 'CLINICAL_CARE',
        purposeDescription: 'Patient-authorized E2E clinical care',
        status: overrides.status ?? SharePermissionStatus.ACTIVE,
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    const userId = { in: [owner.id, doctor.id] };
    await prisma.sleepEntry.deleteMany({ where: { userId } });
    await prisma.activityEntry.deleteMany({ where: { userId } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: userId } });
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: accounts.map((account) => account.email) } } });
    } finally {
      await app?.close();
    }
  });

  describe('recording', () => {
    it('records a night with her own words, as entered through the form, and audits field names only', async () => {
      const response = await post('/health/sleep', { ...night, durationMinutes: 420, quality: 'POOR', note: 'woke twice, private-marker' }).expect(201);

      expect(response.body).toMatchObject({
        userId: owner.id,
        startedAt: night.startedAt,
        endedAt: night.endedAt,
        durationMinutes: 420,
        quality: 'POOR',
        note: 'woke twice, private-marker',
        revision: 1,
        edited: false,
        provenance: { informationClass: 'USER_REPORTED', inputChannel: 'FORM' },
      });
      expect(response.body.startedOn).toMatchObject({ precision: 'DATETIME' });
      expect(response.body).not.toHaveProperty('startedPrecision');

      const audit = await prisma.auditEvent.findMany({ where: { resourceId: response.body.id } });
      expect(audit.map((event) => event.action)).toContain('CREATE');
      expect(JSON.stringify(audit)).not.toMatch(/private-marker|POOR|420/);
    });

    it('records the same record from a one-request quick write, marked as a quick log', async () => {
      const sleep = await post('/health/sleep/quick', { startedOn: { value: '2026-03-01', precision: 'DAY' }, quality: 'GOOD' }).expect(201);
      expect(sleep.body).toMatchObject({ startedAt: null, startedOn: { value: '2026-03-01', precision: 'DAY' }, endedAt: null, endedOn: null, provenance: { inputChannel: 'QUICK_LOG' } });

      const activity = await post('/health/activities/quick', walk).expect(201);
      expect(activity.body).toMatchObject({ name: 'Walking', durationMinutes: 30, provenance: { inputChannel: 'QUICK_LOG' } });
      await get(`/health/activities/${activity.body.id}`).expect(200);
    });

    it('never takes ownership, provenance or channel from the request', async () => {
      for (const extra of [{ userId: doctor.id }, { source: 'CLINICIAN_ENTERED' }, { verification: 'CLINICIAN_CONFIRMED' }, { inputChannel: 'VOICE' }, { revision: 5 }]) {
        for (const path of ['/health/sleep', '/health/sleep/quick']) await post(path, { ...night, ...extra }).expect(400);
        for (const path of ['/health/activities', '/health/activities/quick']) await post(path, { ...walk, ...extra }).expect(400);
      }
      expect(await counts()).toEqual({ sleep: 0, activity: 0, revisions: 0 });
    });

    it('reads an activity against the list only on an exact whole-text match or her chosen term', async () => {
      const code = async (body: object) => (await post('/health/activities', { ...walk, ...body }).expect(201)).body;
      expect(await code({ name: 'jogging' })).toMatchObject({ name: 'jogging', termCode: 'RUNNING', termMapping: 'MAPPED' });
      expect(await code({ name: 'walked the dog' })).toMatchObject({ name: 'walked the dog', termCode: null, termMapping: 'UNMAPPED' });
      expect(await code({ name: 'walked the dog', termCode: 'WALKING', effort: 'LIGHT' })).toMatchObject({ termCode: 'WALKING', effort: 'LIGHT' });
      await post('/health/activities', { ...walk, termCode: 'FLYING' }).expect(400);
      const list = await get('/health/vocabularies/activity-kind').expect(200);
      expect(JSON.stringify(list.body)).toContain('HOUSEHOLD_OR_WORK');
    });

    it('keeps an unknown or approximate start as she stated it', async () => {
      const unknown = await post('/health/activities', { name: 'Yoga', startedOn: { value: null, precision: 'UNKNOWN' } }).expect(201);
      expect(unknown.body).toMatchObject({ startedAt: null, startedOn: { value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' }, durationMinutes: null });
      const month = await post('/health/sleep', { startedOn: { value: '2026-02', precision: 'MONTH' }, durationMinutes: 300 }).expect(201);
      expect(month.body.startedOn).toMatchObject({ value: '2026-02', precision: 'MONTH' });
    });

    it('refuses what is missing, malformed or certainly wrong, and writes nothing', async () => {
      const refused: Array<[string, object]> = [
        ['/health/sleep', { quality: 'GOOD' }],
        ['/health/sleep', { startedAt: night.startedAt }],
        ['/health/sleep', { startedAt: night.startedAt, note: 'only a note' }],
        ['/health/sleep', { startedAt: night.endedAt, endedAt: night.startedAt }],
        ['/health/sleep', { ...night, durationMinutes: 481 }],
        ['/health/sleep', { ...night, durationMinutes: 0 }],
        ['/health/sleep', { ...night, durationMinutes: 10081 }],
        ['/health/sleep', { ...night, durationMinutes: 1.5 }],
        ['/health/sleep', { ...night, durationMinutes: '60' }],
        ['/health/sleep', { ...night, quality: 'GREAT' }],
        ['/health/sleep', { ...night, startedOn: { value: '2026-03-01', precision: 'DAY' } }],
        ['/health/sleep', { startedOn: { value: '2026-02-30', precision: 'DAY' }, quality: 'GOOD' }],
        ['/health/sleep', { ...night, note: 'x'.repeat(2001) }],
        ['/health/sleep', { ...night, note: 'a\u0000b' }],
        ['/health/activities', { startedAt: walk.startedAt }],
        ['/health/activities', { ...walk, name: '   ' }],
        ['/health/activities', { ...walk, name: 'x'.repeat(161) }],
        ['/health/activities', { name: 'Walking' }],
        ['/health/activities', { ...walk, effort: 'EXTREME' }],
        ['/health/activities', { ...walk, calories: 200 }],
      ];
      for (const [path, body] of refused) {
        const response = await post(path, body);
        expect(response.status, `${path} ${JSON.stringify(body).slice(0, 80)}`).toBe(400);
      }
      expect(await counts()).toEqual({ sleep: 0, activity: 0, revisions: 0 });
    });

    it('accepts a duration shorter than the night, exactly the night, or any duration the stated days could hold', async () => {
      await post('/health/sleep', { ...night, durationMinutes: 480 }).expect(201);
      await post('/health/sleep', { ...night, durationMinutes: 1 }).expect(201);
      const day = { value: '2026-03-01', precision: 'DAY' };
      await post('/health/sleep', { startedOn: day, endedOn: day, durationMinutes: 600 }).expect(201);
    });
  });

  describe('retries', () => {
    it('creates once per key, separately for the form and the quick route', async () => {
      const key = randomUUID();
      const first = await post('/health/sleep', night).set('Idempotency-Key', key).expect(201);
      const again = await post('/health/sleep', night).set('Idempotency-Key', key).expect(201);
      expect(again.body.id).toBe(first.body.id);
      expect(again.headers['idempotent-replayed']).toBe('true');
      await post('/health/sleep', { ...night, quality: 'FAIR' }).set('Idempotency-Key', key).expect(422);

      const quick = await post('/health/sleep/quick', night).set('Idempotency-Key', key).expect(201);
      expect(quick.body.id).not.toBe(first.body.id);
      expect((await counts()).sleep).toBe(2);

      await server().delete(`/health/sleep/${first.body.id}`).set(as(owner)).expect(200);
      await post('/health/sleep', night).set('Idempotency-Key', key).expect(409);
    });

    it('creates one activity when the same key arrives several times at once', async () => {
      const key = randomUUID();
      const responses = await Promise.all(Array.from({ length: 4 }, () => post('/health/activities/quick', walk).set('Idempotency-Key', key)));
      expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201]);
      expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);
      expect((await counts()).activity).toBe(1);
    });
  });

  describe('editing and deleting', () => {
    it('keeps history of an edit, judges the entry as it would be afterwards, and refuses a stale revision', async () => {
      const entry = (await post('/health/sleep', { startedAt: night.startedAt, quality: 'POOR' }).expect(201)).body;
      const path = `/health/sleep/${entry.id}`;

      await patch(path, {}).expect(400);
      await patch(path, { quality: null }).expect(400);
      await patch(path, { startedAt: null }).expect(400);
      await patch(path, { endedAt: '2026-02-01T00:00:00.000Z' }).expect(400);
      expect((await counts()).revisions).toBe(0);

      const updated = await patch(path, { quality: null, endedAt: night.endedAt, expectedRevision: 1, revisionReason: 'USER_CORRECTION' }).expect(200);
      expect(updated.body).toMatchObject({ quality: null, endedAt: night.endedAt, revision: 2, edited: true, corrected: true });
      await patch(path, { durationMinutes: 481 }).expect(400);
      await patch(path, { quality: 'GOOD', expectedRevision: 1 }).expect(409);

      const history = await get(`/health/records/sleep/${entry.id}/revisions`).expect(200);
      expect(JSON.stringify(history.body)).toContain('POOR');
    });

    it('re-reads the vocabulary only when the name or term changes', async () => {
      const entry = (await post('/health/activities', walk).expect(201)).body;
      const path = `/health/activities/${entry.id}`;
      expect((await patch(path, { name: 'Walking' }).expect(200)).body).toMatchObject({ termCode: 'WALKING', revision: 1 });
      expect((await patch(path, { name: 'Swimming' }).expect(200)).body).toMatchObject({ name: 'Swimming', termCode: 'SWIMMING', revision: 2 });
      await get(`/health/records/activities/${entry.id}/revisions`).expect(200);
    });

    it('deletes the entry with its history', async () => {
      const entry = (await post('/health/activities', walk).expect(201)).body;
      await patch(`/health/activities/${entry.id}`, { durationMinutes: 45 }).expect(200);
      await server().delete(`/health/activities/${entry.id}`).set(as(owner)).expect(200);
      await get(`/health/activities/${entry.id}`).expect(404);
      expect(await prisma.recordRevision.count({ where: { recordId: entry.id } })).toBe(0);
    });
  });

  describe('who can see them (sharing matrix)', () => {
    const KINDS = [
      { path: '/health/sleep', route: 'sleep', body: night },
      { path: '/health/activities', route: 'activities', body: walk },
    ];

    async function reads(id: string, kind: (typeof KINDS)[number]) {
      return {
        one: (await get(`${kind.path}/${id}`, doctor)).status,
        list: (await get(`${kind.path}/shared/${owner.id}`, doctor)).status,
        history: (await get(`/health/records/${kind.route}/${id}/revisions`, doctor)).status,
      };
    }

    it('shows nothing without a share, and nothing through any scope but LIFESTYLE', async () => {
      for (const kind of KINDS) {
        const id = (await post(kind.path, kind.body).expect(201)).body.id;
        const closed = await reads(id, kind);
        expect(closed, kind.route).toEqual({ one: 404, list: 403, history: 404 });

        for (const scope of ['WELLBEING', 'SYMPTOMS', 'MEASUREMENTS', 'HEALTH_TIMELINE', 'PROFILE', 'REPRODUCTIVE_HEALTH']) {
          await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
          await share([scope]);
          expect(await reads(id, kind), `${kind.route} ${scope}`).toEqual(closed);
        }
      }
    });

    it('lets a LIFESTYLE share for clinical care read, and never write', async () => {
      await share(['LIFESTYLE']);
      for (const kind of KINDS) {
        const id = (await post(kind.path, kind.body).expect(201)).body.id;
        expect(await reads(id, kind), kind.route).toEqual({ one: 200, list: 200, history: 200 });
        const list = await get(`${kind.path}/shared/${owner.id}`, doctor).expect(200);
        expect(list.body.data.map((row: { id: string }) => row.id)).toEqual([id]);
        // The doctor's own list stays their own.
        expect((await get(kind.path, doctor).expect(200)).body.data).toEqual([]);

        await patch(`${kind.path}/${id}`, { note: 'changed by someone else' }, doctor).expect(404);
        await server().delete(`${kind.path}/${id}`).set(as(doctor)).expect(404);
        expect((await get(`${kind.path}/${id}`).expect(200)).body).toMatchObject({ revision: 1, note: null });
      }
    });

    it('stops with a revoked share, a share for another purpose, and without sign-in', async () => {
      const id = (await post('/health/sleep', night).expect(201)).body.id;
      for (const overrides of [{ status: SharePermissionStatus.REVOKED }, { purposeKey: 'RESEARCH' }]) {
        await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
        await share(['LIFESTYLE'], overrides);
        await get(`/health/sleep/${id}`, doctor).expect(404);
        await get(`/health/sleep/shared/${owner.id}`, doctor).expect(403);
      }
      await server().get(`/health/sleep/${id}`).expect(401);
      await server().post('/health/activities/quick').send(walk).expect(401);
      await get(`/health/sleep/shared/does-not-exist`, doctor).expect(403);
    });

    it('does not accept another woman\'s entry as a page cursor', async () => {
      const theirs = (await post('/health/sleep', night, doctor).expect(201)).body.id;
      await get(`/health/sleep?cursor=${theirs}`).expect(400);
    });
  });

  describe('lists and timeline', () => {
    const starts = [
      { startedAt: '2026-03-05T08:00:00.000Z' },
      { startedOn: { value: '2026-03-04', precision: 'DAY' } },
      { startedOn: { value: '2026-02', precision: 'MONTH' } },
      { startedOn: { value: '2025', precision: 'YEAR' } },
      { startedAt: '2026-03-05T08:00:00.000Z' },
    ];

    it('pages newest first, each entry exactly once, over mixed precisions', async () => {
      const ids: string[] = [];
      for (const start of [...starts, { startedOn: { value: null, precision: 'UNKNOWN' } }]) {
        ids.push((await post('/health/activities', { name: 'Walking', ...start }).expect(201)).body.id);
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: Array<{ id: string }>; nextCursor: string | null } } = await get(`/health/activities?limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        seen.push(...page.body.data.map((row) => row.id));
        cursor = page.body.nextCursor;
      } while (cursor);
      expect([...seen].sort()).toEqual([...ids].sort());
      // The UNKNOWN one is placed by when it was saved (newest here); the others by their start.
      expect(seen[0]).toBe(ids[5]);
      expect(seen.slice(-3)).toEqual([ids[1], ids[2], ids[3]]);
      await get('/health/activities?limit=101').expect(400);
    });

    it('puts each entry on her timeline once, without the note; an unknown date goes to the undated list', async () => {
      const sleep = (await post('/health/sleep', { ...night, quality: 'FAIR', note: 'private-marker' }).expect(201)).body;
      const activity = (await post('/health/activities', { ...walk, effort: 'MODERATE', note: 'private-marker' }).expect(201)).body;
      const undated = (await post('/health/activities', { name: 'Dancing', startedOn: { value: null, precision: 'UNKNOWN' } }).expect(201)).body;

      const items: Array<{ id: string; title: string; summary: string | null; provenance: { sourceId: string } }> = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: typeof items; pageInfo: { nextCursor: string | null } } } = await get(`/health/timeline?types=SLEEP,ACTIVITY&limit=1${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        items.push(...page.body.data);
        cursor = page.body.pageInfo.nextCursor;
      } while (cursor);

      expect(items.map((item) => item.id)).toEqual([`SLEEP:${sleep.id}`, `ACTIVITY:${activity.id}`]);
      expect(items.map((item) => [item.title, item.summary])).toEqual([['Sleep', 'FAIR'], ['Walking', '30 min · MODERATE']]);
      expect(JSON.stringify(items)).not.toContain('private-marker');

      const without = await get('/health/timeline/undated?types=ACTIVITY').expect(200);
      expect(without.body.data.map((item: { provenance: { sourceId: string } }) => item.provenance.sourceId)).toEqual([undated.id]);
      expect((await get('/health/timeline?types=SLEEP,ACTIVITY', doctor).expect(200)).body.data).toEqual([]);
    });
  });
});
