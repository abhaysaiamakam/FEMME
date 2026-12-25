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

/** M10.1 stage C: food and drink logs. Synthetic data only. */
describe('Food and hydration PostgreSQL E2E', () => {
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
      .set('User-Agent', `FEMME-Food-Hydration-${label}`)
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

  const meal = { mealType: 'LUNCH', description: 'Rice and dal', occurredAt: '2026-03-01T13:00:00.000Z' };
  const water = { amount: 250, unit: 'mL', drink: 'Water', occurredAt: '2026-03-01T09:00:00.000Z' };

  const counts = async () => ({
    food: await prisma.foodEntry.count({ where: { userId: owner.id } }),
    drinks: await prisma.hydrationEntry.count({ where: { userId: owner.id } }),
    revisions: await prisma.recordRevision.count({ where: { userId: owner.id } }),
  });

  const share = (scopes: string[]) =>
    prisma.sharePermission.create({
      data: { ownerId: owner.id, recipientId: doctor.id, scopes, purposeKey: 'CLINICAL_CARE', purposeDescription: 'Patient-authorized E2E clinical care', status: SharePermissionStatus.ACTIVE, grantedAt: new Date(), acceptedAt: new Date() },
    });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await createVerifiedUser('owner');
    doctor = await createVerifiedUser('doctor');
  }, 60_000);

  beforeEach(async () => {
    const userId = { in: [owner.id, doctor.id] };
    await prisma.foodEntry.deleteMany({ where: { userId } });
    await prisma.hydrationEntry.deleteMany({ where: { userId } });
    await prisma.sharePermission.deleteMany({ where: { ownerId: userId } });
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: accounts.map((account) => account.email) } } });
    } finally {
      await app?.close();
    }
  });

  describe('food', () => {
    it('records a meal in her words with only the groups she chose, and audits no content', async () => {
      const plain = await post('/health/food', meal).expect(201);
      // "Rice and dal" is never turned into food groups by the server.
      expect(plain.body).toMatchObject({ mealType: 'LUNCH', description: 'Rice and dal', categories: [], categoriesVersion: null, provenance: { inputChannel: 'FORM' } });

      const grouped = await post('/health/food', { ...meal, description: 'private-marker', categories: ['GRAINS', 'PULSES'] }).expect(201);
      expect(grouped.body).toMatchObject({ categories: ['GRAINS', 'PULSES'], categoriesVersion: 1 });
      const audit = await prisma.auditEvent.findMany({ where: { resourceId: grouped.body.id } });
      expect(JSON.stringify(audit)).not.toMatch(/private-marker|GRAINS|LUNCH/);

      const quick = await post('/health/food/quick', { ...meal, mealType: 'SNACK' }).expect(201);
      expect(quick.body.provenance.inputChannel).toBe('QUICK_LOG');
    });

    it('has no field for calories, nutrients, targets or scores, and refuses what is malformed, writing nothing', async () => {
      const refused: object[] = [
        { ...meal, calories: 400 },
        { ...meal, protein: 12 },
        { ...meal, target: 2000 },
        { ...meal, healthy: true },
        { ...meal, userId: doctor.id },
        { ...meal, source: 'CLINICIAN_ENTERED' },
        { ...meal, mealType: 'BRUNCH' },
        { description: 'x', occurredAt: meal.occurredAt },
        { mealType: 'LUNCH', occurredAt: meal.occurredAt },
        { mealType: 'LUNCH', description: 'x' },
        { ...meal, description: '   ' },
        { ...meal, description: 'x'.repeat(501) },
        { ...meal, description: 'a\u0000b' },
        { ...meal, categories: ['JUNK'] },
        { ...meal, categories: ['GRAINS', 'GRAINS'] },
        { ...meal, categories: 'GRAINS' },
        { ...meal, categories: Array.from({ length: 11 }, (_v, index) => `C${index}`) },
      ];
      for (const body of refused) expect((await post('/health/food', body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(await counts()).toEqual({ food: 0, drinks: 0, revisions: 0 });
    });

    it('keeps history of an edit; the same groups sent again change nothing', async () => {
      const entry = (await post('/health/food', { ...meal, categories: ['GRAINS'] }).expect(201)).body;
      const path = `/health/food/${entry.id}`;
      expect((await patch(path, { categories: ['GRAINS'] }).expect(200)).body.revision).toBe(1);
      await patch(path, { occurredAt: null }).expect(400);
      await patch(path, { categories: ['NOPE'] }).expect(400);
      const cleared = await patch(path, { categories: null, expectedRevision: 1 }).expect(200);
      expect(cleared.body).toMatchObject({ categories: [], categoriesVersion: null, revision: 2 });
      await patch(path, { description: 'Other', expectedRevision: 1 }).expect(409);
      const history = await get(`/health/records/food/${entry.id}/revisions`).expect(200);
      expect(JSON.stringify(history.body)).toContain('GRAINS');
    });
  });

  describe('drinks', () => {
    it('keeps the amount exactly with a registry volume unit, and the drink only as she named it', async () => {
      const entry = (await post('/health/hydration', water).expect(201)).body;
      expect(entry).toMatchObject({ amount: '250', unit: 'mL', unitCode: 'mL', unitMapping: 'EXACT', drink: 'Water', termCode: 'WATER' });

      const spelled = (await post('/health/hydration', { amount: 0.3333, unit: 'litres', drink: 'lemon water', occurredAt: water.occurredAt }).expect(201)).body;
      expect(spelled).toMatchObject({ amount: '0.3333', unit: 'L', unitMapping: 'NORMALISED', drink: 'lemon water', termCode: null, termMapping: 'UNMAPPED' });

      const unnamed = (await post('/health/hydration/quick', { amount: 8, unit: 'fl oz', occurredOn: { value: '2026-03-01', precision: 'DAY' } }).expect(201)).body;
      // Nothing is assumed about an unnamed drink: it is not taken to be water.
      expect(unnamed).toMatchObject({ drink: null, termCode: null, termMapping: null, provenance: { inputChannel: 'QUICK_LOG' } });
    });

    it('refuses an amount or unit that is not a volume, writing nothing', async () => {
      const refused: object[] = [
        { ...water, amount: 0 },
        { ...water, amount: -1 },
        { ...water, amount: 100001 },
        { ...water, amount: 0.00001 },
        { ...water, amount: '250' },
        { ...water, unit: 'kg' },
        { ...water, unit: 'glass' },
        { ...water, unit: '' },
        { amount: 250, occurredAt: water.occurredAt },
        { unit: 'mL', occurredAt: water.occurredAt },
        { amount: 250, unit: 'mL' },
        { ...water, drink: '  ' },
        { amount: 250, unit: 'mL', termCode: 'TEA', occurredAt: water.occurredAt },
        { ...water, termCode: 'WINE' },
        { ...water, goal: 2000 },
        { ...water, unitCode: 'L' },
      ];
      for (const body of refused) expect((await post('/health/hydration', body)).status, JSON.stringify(body)).toBe(400);
      expect(await counts()).toEqual({ food: 0, drinks: 0, revisions: 0 });
    });

    it('treats another spelling of the stored unit as no change, and re-reads a changed drink', async () => {
      const entry = (await post('/health/hydration', water).expect(201)).body;
      const path = `/health/hydration/${entry.id}`;
      expect((await patch(path, { unit: 'ml', amount: 250, drink: 'Water' }).expect(200)).body).toMatchObject({ revision: 1, unitMapping: 'EXACT' });
      await patch(path, { unit: 'mmHg' }).expect(400);
      expect((await patch(path, { unit: 'L', amount: 0.25 }).expect(200)).body).toMatchObject({ unit: 'L', amount: '0.25', revision: 2 });
      expect((await patch(path, { drink: 'chai' }).expect(200)).body).toMatchObject({ termCode: 'TEA', revision: 3 });
      expect((await patch(path, { drink: null }).expect(200)).body).toMatchObject({ drink: null, termCode: null, termMapping: null });
      await patch(path, { termCode: 'TEA' }).expect(400);
    });

    it('creates one drink when the same key arrives several times at once', async () => {
      const key = randomUUID();
      const responses = await Promise.all(Array.from({ length: 4 }, () => post('/health/hydration/quick', water).set('Idempotency-Key', key)));
      expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201]);
      expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);
      expect((await counts()).drinks).toBe(1);
      await post('/health/hydration/quick', { ...water, amount: 300 }).set('Idempotency-Key', key).expect(422);
    });
  });

  describe('who can see them (sharing matrix)', () => {
    const KINDS = [
      { path: '/health/food', route: 'food', body: meal },
      { path: '/health/hydration', route: 'hydration', body: water },
    ];
    const reads = async (id: string, kind: (typeof KINDS)[number]) => ({
      one: (await get(`${kind.path}/${id}`, doctor)).status,
      list: (await get(`${kind.path}/shared/${owner.id}`, doctor)).status,
      history: (await get(`/health/records/${kind.route}/${id}/revisions`, doctor)).status,
    });

    it('opens only with a LIFESTYLE share, which never writes', async () => {
      for (const kind of KINDS) {
        const id = (await post(kind.path, kind.body).expect(201)).body.id;
        for (const scopes of [[], ['WELLBEING'], ['MEASUREMENTS'], ['SYMPTOMS'], ['HEALTH_TIMELINE'], ['PROFILE']]) {
          await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
          if (scopes.length) await share(scopes);
          expect(await reads(id, kind), `${kind.route} ${scopes.join(',')}`).toEqual({ one: 404, list: 403, history: 404 });
        }
        await prisma.sharePermission.deleteMany({ where: { ownerId: owner.id } });
        await share(['LIFESTYLE']);
        expect(await reads(id, kind), kind.route).toEqual({ one: 200, list: 200, history: 200 });
        await patch(`${kind.path}/${id}`, { occurredAt: '2026-01-01T00:00:00.000Z' }, doctor).expect(404);
        await server().delete(`${kind.path}/${id}`).set(as(doctor)).expect(404);
        await server().get(`${kind.path}/${id}`).expect(401);
        expect((await get(`${kind.path}/${id}`).expect(200)).body.revision).toBe(1);
      }
    });
  });

  describe('lists and timeline', () => {
    it('pages newest first, each drink exactly once', async () => {
      const ids: string[] = [];
      for (const when of [{ occurredAt: '2026-03-05T08:00:00.000Z' }, { occurredOn: { value: '2026-03-04', precision: 'DAY' } }, { occurredOn: { value: '2026-02', precision: 'MONTH' } }, { occurredOn: { value: '2025', precision: 'YEAR' } }]) {
        ids.push((await post('/health/hydration', { amount: 100, unit: 'mL', ...when }).expect(201)).body.id);
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: Array<{ id: string }>; nextCursor: string | null } } = await get(`/health/hydration?limit=3${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        seen.push(...page.body.data.map((row) => row.id));
        cursor = page.body.nextCursor;
      } while (cursor);
      expect(seen).toEqual(ids);
    });

    it('shows each meal and drink once on her timeline, never added up', async () => {
      const food = (await post('/health/food', meal).expect(201)).body;
      const first = (await post('/health/hydration', water).expect(201)).body;
      const second = (await post('/health/hydration', { amount: 1.5, unit: 'L', occurredAt: '2026-03-01T08:00:00.000Z' }).expect(201)).body;
      const response = await get('/health/timeline?types=FOOD,HYDRATION').expect(200);
      expect(response.body.data.map((item: { id: string; title: string; summary: string }) => [item.id, item.title, item.summary])).toEqual([
        [`FOOD:${food.id}`, 'Rice and dal', 'LUNCH'],
        [`HYDRATION:${first.id}`, 'Water', '250 mL'],
        [`HYDRATION:${second.id}`, 'Drink', '1.5 L'],
      ]);
      expect((await get('/health/timeline?types=FOOD,HYDRATION', doctor).expect(200)).body.data).toEqual([]);
    });
  });
});
