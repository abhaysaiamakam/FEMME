import { randomUUID } from 'node:crypto';

import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RetentionService } from '../src/modules/data-rights/retention/retention.service.js';
import { OFFLINE_CREATE_ROUTES, OFFLINE_WINDOW_MS } from '../src/modules/idempotency/offline-operation.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.9 stage A (PLT-017; D3, D4, D5): a create replayed from an offline queue makes one record, for the whole offline
 * window, and a request without the headers behaves as before. Synthetic data.
 */
const DAY = 86_400_000;

type Table = 'cycleRecord' | 'bleedingDay' | 'symptomEntry' | 'sleepEntry' | 'wellbeingCheckIn' | 'activityEntry' | 'foodEntry' | 'hydrationEntry' | 'journalEntry' | 'measurement' | 'medicationDoseLog' | 'reproductiveObservation';
interface Case {
  route: string;
  table: Table;
  body: (n: number) => Record<string, unknown>;
  rows?: number;
}
const at = (n: number) => `2026-02-${String((n % 20) + 1).padStart(2, '0')}T10:00:00.000Z`;
const onDay = (n: number) => `2026-02-${String((n % 20) + 1).padStart(2, '0')}`;
const sleep = (n: number) => ({ startedAt: at(n), quality: 'GOOD' });
const checkIn = (n: number) => ({ kind: 'MOOD', rating: 3, occurredAt: at(n) });
const activity = (n: number) => ({ name: 'Walking', startedAt: at(n) });
const food = (n: number) => ({ mealType: 'LUNCH', description: 'Synthetic meal', occurredAt: at(n) });
const water = (n: number) => ({ amount: 250, unit: 'mL', occurredAt: at(n) });
const symptom = (n: number) => ({ name: 'Headache', startedAt: at(n) });

const CASES: Case[] = [
  { route: '/health/cycles', table: 'cycleRecord', body: () => ({ periodStart: '2026-01-03' }) },
  { route: '/health/bleeding-days', table: 'bleedingDay', body: (n) => ({ day: onDay(n), intensity: 'LIGHT' }) },
  { route: '/health/symptoms', table: 'symptomEntry', body: symptom },
  { route: '/health/symptoms/quick', table: 'symptomEntry', body: symptom },
  { route: '/health/sleep', table: 'sleepEntry', body: sleep },
  { route: '/health/sleep/quick', table: 'sleepEntry', body: sleep },
  { route: '/health/check-ins', table: 'wellbeingCheckIn', body: checkIn },
  { route: '/health/check-ins/quick', table: 'wellbeingCheckIn', body: checkIn },
  { route: '/health/activities', table: 'activityEntry', body: activity },
  { route: '/health/activities/quick', table: 'activityEntry', body: activity },
  { route: '/health/food', table: 'foodEntry', body: food },
  { route: '/health/food/quick', table: 'foodEntry', body: food },
  { route: '/health/hydration', table: 'hydrationEntry', body: water },
  { route: '/health/hydration/quick', table: 'hydrationEntry', body: water },
  { route: '/health/journal', table: 'journalEntry', body: (n) => ({ content: 'Synthetic note', occurredAt: at(n) }) },
  { route: '/health/measurements', table: 'measurement', body: (n) => ({ type: 'WEIGHT', value: 64.5, unit: 'kg', measuredAt: at(n) }) },
  { route: '/health/measurements/blood-pressure', table: 'measurement', rows: 2, body: (n) => ({ systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: at(n) }) },
  { route: '/health/medications/:medicationId/doses', table: 'medicationDoseLog', body: (n) => ({ status: 'TAKEN', takenAt: at(n) }) },
  { route: '/health/reproductive-observations', table: 'reproductiveObservation', body: (n) => ({ type: 'BASAL_BODY_TEMPERATURE', observedOn: onDay(n), numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' }) },
];

describe('offline creates (e2e, M2.9 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const token = (await login(app, created)).accessToken;
    const medication = await http().post('/health/medications').set('Authorization', `Bearer ${token}`).send({ name: 'Synthetic medication' }).expect(201);
    return { userId: created.userId, auth: { Authorization: `Bearer ${token}` }, medicationId: medication.body.id as string };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const path = (her: Her, route: string) => route.replace(':medicationId', her.medicationId);
  const operation = () => randomUUID().replace(/-/g, '');
  const queued = (ago = 3_600_000) => new Date(Date.now() - ago).toISOString();
  const replay = (her: Her, route: string, body: object, id: string, when = queued()) =>
    http().post(path(her, route)).set(her.auth).set('Offline-Operation', id).set('Offline-Queued-At', when).send(body);
  const count = (her: Her, table: Table): Promise<number> => (prisma[table] as unknown as { count(args: object): Promise<number> }).count({ where: table === 'medicationDoseLog' ? { medication: { userId: her.userId } } : { userId: her.userId } });
  const markers = (her: Her) => prisma.idempotencyRecord.findMany({ where: { userId: her.userId, offline: true } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('lists exactly the routes that exist', () => {
    const routes = app
      .get(DiscoveryService)
      .getControllers()
      .flatMap((wrapper) => {
        const type = wrapper.metatype as (new () => unknown) | undefined;
        if (!type) return [];
        const base = Reflect.getMetadata(PATH_METADATA, type) as string;
        return Object.getOwnPropertyNames(type.prototype).flatMap((name) => {
          const handler = (type.prototype as Record<string, unknown>)[name] as object;
          if (typeof handler !== 'function' || Reflect.getMetadata(METHOD_METADATA, handler) !== RequestMethod.POST) return [];
          const sub = Reflect.getMetadata(PATH_METADATA, handler) as string;
          return [`POST /${[base, sub].filter((part) => part && part !== '/').join('/')}`];
        });
      });
    for (const route of OFFLINE_CREATE_ROUTES) expect(routes, route).toContain(route);
    expect([...OFFLINE_CREATE_ROUTES].sort()).toEqual(CASES.map((c) => `POST ${c.route}`).sort());
  });

  it.each(CASES)('$route: a replay makes no second record and says so', async ({ route, table, body, rows = 1 }) => {
    const her = await account();
    const id = operation();
    const before = await count(her, table);
    const first = await replay(her, route, body(1), id).expect(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    const again = await replay(her, route, body(1), id).expect(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id ?? again.body.pairingId).toBe(first.body.id ?? first.body.pairingId);
    expect((await count(her, table)) - before).toBe(rows);
    const [marker] = await markers(her);
    expect(marker.expiresAt.getTime() - marker.createdAt.getTime()).toBe(OFFLINE_WINDOW_MS);
    expect(marker.operation).toBe('CREATE');
  });

  it('applies two replays arriving at once only once', async () => {
    const her = await account();
    for (let round = 0; round < 5; round += 1) {
      const id = operation();
      const before = await count(her, 'symptomEntry');
      const results = await Promise.all([1, 2, 3].map(() => replay(her, '/health/symptoms', symptom(round), id)));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect((await count(her, 'symptomEntry')) - before).toBe(1);
    }
  });

  it('lets one of two different requests with the same id win when they arrive at once', async () => {
    const her = await account();
    for (let round = 0; round < 5; round += 1) {
      const id = operation();
      const before = (await count(her, 'symptomEntry')) + (await count(her, 'sleepEntry'));
      const results = await Promise.all([replay(her, '/health/symptoms', symptom(round), id), replay(her, '/health/sleep', sleep(round), id)]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 422]);
      expect((await count(her, 'symptomEntry')) + (await count(her, 'sleepEntry')) - before).toBe(1);
    }
  });

  it('keeps one operation id to one request: another body or route is refused', async () => {
    const her = await account();
    const id = operation();
    await replay(her, '/health/symptoms', symptom(1), id).expect(201);
    for (const [route, body] of [['/health/symptoms', symptom(2)], ['/health/symptoms/quick', symptom(1)], ['/health/sleep', sleep(1)]] as const) {
      expect((await replay(her, route, body, id).expect(422)).body.error).toBe('IDEMPOTENCY_KEY_REUSED');
    }
    expect(await count(her, 'symptomEntry')).toBe(1);
    expect(await count(her, 'sleepEntry')).toBe(0);
  });

  it('is hers alone, and apart from ordinary Idempotency-Keys', async () => {
    const her = await account();
    const other = await account();
    const id = operation();
    const mine = (await replay(her, '/health/symptoms', symptom(1), id).expect(201)).body.id;
    const theirs = (await replay(other, '/health/symptoms', symptom(1), id).expect(201)).body.id;
    expect(theirs).not.toBe(mine);
    // the same value as an ordinary key is a different thing
    const keyed = await http().post('/health/symptoms').set(her.auth).set('Idempotency-Key', id).send(symptom(1)).expect(201);
    expect(keyed.headers['idempotent-replayed']).toBeUndefined();
    expect(await count(her, 'symptomEntry')).toBe(2);
  });

  it('never recreates a record deleted meanwhile', async () => {
    const her = await account();
    const id = operation();
    const created = (await replay(her, '/health/symptoms', symptom(1), id).expect(201)).body;
    await http().delete(`/health/symptoms/${created.id}`).set(her.auth).expect(200);
    expect((await replay(her, '/health/symptoms', symptom(1), id).expect(409)).body.error).toBe('IDEMPOTENCY_RESOURCE_GONE');
    expect(await count(her, 'symptomEntry')).toBe(0);
  });

  it('refuses what waited longer than the window, and unusable headers', async () => {
    const her = await account();
    const send = (id: string | undefined, when: string | undefined, extra: Record<string, string> = {}) => {
      const call = http().post('/health/symptoms').set(her.auth).set(extra);
      if (id !== undefined) call.set('Offline-Operation', id);
      if (when !== undefined) call.set('Offline-Queued-At', when);
      return call.send(symptom(1));
    };
    expect((await send(operation(), queued(OFFLINE_WINDOW_MS + 60_000)).expect(409)).body.error).toBe('SYNC_TOO_OLD');
    for (const [id, when] of [
      [undefined, queued()], [operation(), undefined], ['short', queued()], ['x'.repeat(129), queued()], ['with spaces in the id!!', queued()],
      [operation(), 'yesterday'], [operation(), '2026-02-30T10:00:00Z'], [operation(), '2026-02-10T10:00:00'], [operation(), '2026-02-10'], [operation(), new Date(Date.now() + 2 * DAY).toISOString()],
    ] as Array<[string | undefined, string | undefined]>) {
      expect((await send(id, when).expect(400)).body.error, `${id} ${when}`).toBe('OFFLINE_OPERATION_INVALID');
    }
    expect((await send(operation(), queued(), { 'Idempotency-Key': operation() }).expect(400)).body.error).toBe('OFFLINE_OPERATION_INVALID');
    expect(await count(her, 'symptomEntry')).toBe(0);
    // inside the window, a slightly fast clock and a zone offset are fine
    await send(operation(), queued(OFFLINE_WINDOW_MS - 60_000)).expect(201);
    await send(operation(), new Date(Date.now() + 3_600_000).toISOString()).expect(201);
    await send(operation(), '2026-12-08T10:00:00.5+05:30'.replace('2026-12-08', new Date(Date.now() - DAY).toISOString().slice(0, 10))).expect(201);
  });

  it('refuses the headers wherever the protection does not exist, and changes nothing there', async () => {
    const her = await account();
    // conditions are online-only (D3); symptom changes became protected in stage B (offline-change e2e)
    const entry = (await http().post('/health/conditions').set(her.auth).send({ name: 'Synthetic condition' }).expect(201)).body;
    const offline = { 'Offline-Operation': operation(), 'Offline-Queued-At': queued() };
    const refused = [
      http().post('/health/conditions').set(her.auth).set(offline).send({ name: 'Synthetic' }),
      http().post('/health/medications').set(her.auth).set(offline).send({ name: 'Synthetic' }),
      http().patch(`/health/conditions/${entry.id}`).set(her.auth).set(offline).send({ name: 'Changed' }),
      http().delete(`/health/conditions/${entry.id}`).set(her.auth).set(offline),
      http().get('/health/symptoms').set(her.auth).set(offline),
    ];
    for (const call of refused) expect((await call.expect(400)).body.error).toBe('OFFLINE_NOT_SUPPORTED');
    expect((await http().get(`/health/conditions/${entry.id}`).set(her.auth).expect(200)).body.name).toBe('Synthetic condition');
    expect(await prisma.medicalCondition.count({ where: { userId: her.userId } })).toBe(1);
    // sign-in is still checked first
    await http().post('/health/symptoms').set(offline).send(symptom(1)).expect(401);
  });

  it('is forgotten only after the window, by the retention purge and with the account', async () => {
    const her = await account();
    await replay(her, '/health/symptoms', symptom(1), operation()).expect(201);
    await app.get(RetentionService).run(new Date(Date.now() + 29 * DAY));
    expect(await markers(her)).toHaveLength(1);
    await app.get(RetentionService).run(new Date(Date.now() + 31 * DAY));
    expect(await markers(her)).toHaveLength(0);
    await replay(her, '/health/symptoms', symptom(2), operation()).expect(201);
    await prisma.user.delete({ where: { id: her.userId } });
    expect(await markers(her)).toHaveLength(0);
  });
});
