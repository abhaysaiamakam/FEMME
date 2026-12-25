import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M7.5 stages A and B, against plan section 7. Synthetic data only. */
describe('Fertility journey (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved = process.env.FEMME_CONDITION_MODULES;
  const users: string[] = [];
  let her: { Authorization: string };
  let herId: string;
  const http = () => request(app.getHttpServer());
  const BASE = '/health/fertility';

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const counts = async (userId: string) => [
    await prisma.cycleRecord.count({ where: { userId } }),
    await prisma.reproductiveObservation.count({ where: { userId } }),
    await prisma.recordRevision.count({ where: { userId } }),
  ];
  const observe = (body: object) => http().post('/health/reproductive-observations').set(her).send(body).expect(201);
  const journey = async (auth: { Authorization: string }, state: 'ENABLED' | 'INTERESTED' | null) => {
    const { version } = (await http().get('/onboarding/me').set(auth).expect(200)).body;
    return http().put('/onboarding/me/journeys').set(auth).send({ expectedVersion: version, journeys: state ? [{ key: 'fertility', state }] : [] });
  };

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const first = await account();
    her = first.auth;
    herId = first.id;
  }, 180_000);

  afterAll(async () => {
    if (saved === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = saved;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('opens from the journey, and switching it changes no record (IDN-097, V1)', async () => {
    await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-01', periodEnd: '2026-03-04' }).expect(201);
    await observe({ type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-03-10', numericValue: 36.45, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' });
    await observe({ type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-03-11', numericValue: 97.9, temperatureUnit: 'FAHRENHEIT', measurementMethod: 'ORAL' });
    await observe({ type: 'OVULATION_TEST', observedOn: '2026-03-14', valueCode: 'POSITIVE' });
    await observe({ type: 'CERVICAL_MUCUS', observedOn: '2026-02-20', valueCode: 'EGG_WHITE' });
    const before = await counts(herId);
    await http().get(BASE).set(her).expect(404);
    const catalogue = (await http().get('/onboarding/catalogue').set(her).expect(200)).body.journeys.find((item: { key: string }) => item.key === 'fertility');
    expect(catalogue).toMatchObject({ availability: 'AVAILABLE', enables: ['fertility'] });
    expect((await journey(her, 'ENABLED')).status).toBe(200);
    await http().get(BASE).set(her).expect(200);
    await journey(her, null);
    await http().get(BASE).set(her).expect(404);
    await journey(her, 'ENABLED');
    expect(await counts(herId)).toEqual(before);
  });

  it('shows what she recorded, and no estimate while no method is approved (V2, V3)', async () => {
    const view = await http().get(BASE).set(her).expect(200);
    expect(view.headers['cache-control']).toBe('private, no-store');
    expect(view.body).toMatchObject({ reviewStatus: 'NOT_CLINICALLY_REVIEWED', estimates: { state: 'INACTIVE' } });
    const totals = Object.fromEntries(view.body.sections.map((section: { section: string; total: number }) => [section.section, section.total]));
    expect(totals).toMatchObject({ periods: 2, observations: 4, sleep: 0, medications: 0 });
    const page = await http().get(`${BASE}?section=observations&limit=2`).set(her).expect(200);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.nextCursor).not.toBeNull();
    expect(JSON.stringify(view.body)).not.toMatch(/fertileWindow|fertileDay|chance|shift|peak/i);
  });

  it('charts temperatures as entered, converting only for display, and marks no shift (FER-005, V5)', async () => {
    const plain = await http().get(`${BASE}/temperature`).set(her).expect(200);
    expect(plain.body.shiftMarking).toBe('NOT_AVAILABLE_NO_APPROVED_METHOD');
    expect(plain.body.data.map((point: { observedOn: string; value: string; unit: string; cycleDay: number }) => [point.observedOn, point.value, point.unit, point.cycleDay])).toEqual([
      ['2026-03-10', '36.45', 'CELSIUS', 10], ['2026-03-11', '97.9', 'FAHRENHEIT', 11],
    ]);
    await prisma.userPreferences.upsert({ where: { userId: herId }, update: { temperatureUnit: 'FAHRENHEIT' }, create: { userId: herId, timeZone: 'UTC', language: 'en', temperatureUnit: 'FAHRENHEIT' } });
    const converted = await http().get(`${BASE}/temperature`).set(her).expect(200);
    expect(converted.body.data[0]).toMatchObject({ value: '36.45', unit: 'CELSIUS' });
    expect(JSON.stringify(converted.body.data[0].display)).toContain('97.6');
    const stored = await prisma.reproductiveObservation.findFirstOrThrow({ where: { userId: herId, observedOn: new Date('2026-03-10') } });
    expect([stored.numericValue?.toString(), stored.temperatureUnit]).toEqual(['36.45', 'CELSIUS']);
  });

  it('lists tests and signs with their cycle day, or why it is unknown (FER-006, 007, 011, V2, V4)', async () => {
    const tests = await http().get(`${BASE}/history?type=OVULATION_TEST`).set(her).expect(200);
    expect(tests.body.data).toMatchObject([{ observedOn: '2026-03-14', valueCode: 'POSITIVE', cycleDay: 14, periodStart: '2026-03-01' }]);
    const mucus = await http().get(`${BASE}/history?type=CERVICAL_MUCUS`).set(her).expect(200);
    expect(mucus.body.data).toMatchObject([{ cycleDay: null, cycleDayUnknown: 'BEFORE_FIRST_RECORDED_PERIOD' }]);
    const kept = await prisma.cycleRecord.findFirstOrThrow({ where: { userId: herId } });
    const extra = await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-08' }).expect(201);
    await http().post('/health/duplicates/decisions').set(her).send({ type: 'PERIOD', recordIds: [kept.id, extra.body.id], choice: 'SAME_THING', keptId: kept.id }).expect(201);
    expect((await http().get(`${BASE}/history?type=OVULATION_TEST`).set(her).expect(200)).body.data[0].cycleDay).toBe(14);
  });

  it('keeps recorded and estimated calendar entries apart (FER-010, V4)', async () => {
    const answer = await http().get(`${BASE}/calendar?from=2026-03-01&to=2026-03-31`).set(her).expect(200);
    expect(answer.body.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
    const own = await http().get('/health/calendar?from=2026-03-01&to=2026-03-31').set(her).expect(200);
    expect(answer.body.calendar.days).toEqual(own.body.days);
    expect(JSON.stringify(answer.body)).not.toContain('ESTIMATED_FERTILE_WINDOW');
  });

  it('is hers alone, needs the module, and refuses what is wrong', async () => {
    const other = await account();
    await http().get(`${BASE}/temperature`).set(other.auth).expect(404);
    await http().put('/health/profile/me/modules/fertility').set(other.auth).send({ enabled: true }).expect(200);
    expect((await http().get(`${BASE}/temperature`).set(other.auth).expect(200)).body.data).toEqual([]);
    await http().get(BASE).expect(401);
    for (const query of ['?from=2026-13-01', '?from=2026-03-02&to=2026-03-01', '?userId=x', '?limit=5', '?section=journal']) await http().get(`${BASE}${query}`).set(her).expect(400);
    for (const query of ['', '?type=NOPE']) await http().get(`${BASE}/history${query}`).set(her).expect(400);
  });
});
