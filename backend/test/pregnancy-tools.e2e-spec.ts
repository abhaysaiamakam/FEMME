import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/**
 * H3 stage A: Appointment, MovementSession, Contraction and PlanItem (checklist and birth plan), with the calendar and the overview. Synthetic data only.
 */
describe('Pregnancy tools (e2e, H3 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => dayIn(new Date(Date.now() - days * 86_400_000), 'UTC');
  const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.create({ data: { userId: created.userId, timeZone: 'UTC', language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const pregnancyOf = async (her: Her) => (await http().post('/health/profile/me/pregnancies').set(her.auth).send({ status: 'ONGOING', startedOn: { value: ago(120), precision: 'DAY' } }).expect(201)).body.id as string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps appointments, lists them by kind and date, corrects them with a revision and deletes them', async () => {
    const her = await account();
    const pregnancyId = await pregnancyOf(her);
    const made = (await http().post('/health/appointments').set(her.auth).send({ kind: 'ANTENATAL', title: 'Scan', day: ago(-10), startTime: '10:30', pregnancyId }).expect(201)).body;
    await http().post('/health/appointments').set(her.auth).send({ kind: 'POSTPARTUM', title: 'Check', day: ago(-60) }).expect(201);
    expect((await http().get('/health/appointments').query({ kind: 'ANTENATAL' }).set(her.auth).expect(200)).body.data).toHaveLength(1);
    await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'x', day: ago(-1), startTime: '25:00' }).expect(400);
    await http().patch(`/health/appointments/${made.id}`).set(her.auth).send({ status: 'ATTENDED' }).expect(400); // needs expectedRevision
    const updated = (await http().patch(`/health/appointments/${made.id}`).set(her.auth).send({ status: 'ATTENDED', expectedRevision: made.revision }).expect(200)).body;
    expect(updated).toMatchObject({ status: 'ATTENDED', revision: 2 });
    await http().delete(`/health/appointments/${made.id}`).set(her.auth).expect(200);
    await http().get(`/health/appointments/${made.id}`).set(her.auth).expect(404);
  });

  it('shows urgent guidance whenever she says she is worried, never for a count alone, and never calls a count normal', async () => {
    const her = await account();
    const pregnancyId = await pregnancyOf(her);
    const base = `/health/pregnancy/${pregnancyId}/movement-sessions`;
    const calm = (await http().post(base).set(her.auth).send({ startedAt: iso(120), endedAt: iso(60), movements: 3 }).expect(201)).body;
    expect(calm.guidance).toBeNull();
    const worried = (await http().post(base).set(her.auth).send({ startedAt: iso(50), endedAt: iso(10), movements: 0, worried: true }).expect(201)).body;
    expect(worried.guidance.body).toMatch(/contact your midwife, doctor or maternity unit now/i);
    expect(JSON.stringify(worried)).not.toMatch(/\bnormal\b/i);
    const listed = (await http().get(base).set(her.auth).expect(200)).body.data as Array<{ worried: boolean; guidance: unknown }>;
    expect(listed.filter((s) => s.worried).every((s) => s.guidance !== null)).toBe(true);
    await http().post(base).set(her.auth).send({ startedAt: iso(10), endedAt: iso(50), movements: 1 }).expect(400);
  });

  it('times contractions to the second, and with no approved rule says only the plain "contact your unit if worried"', async () => {
    const her = await account();
    const pregnancyId = await pregnancyOf(her);
    const base = `/health/pregnancy/${pregnancyId}/contractions`;
    for (const minutesAgo of [30, 20, 10]) await http().post(base).set(her.auth).send({ startedAt: iso(minutesAgo), endedAt: new Date(Date.parse(iso(minutesAgo)) + 65_000).toISOString() }).expect(201);
    const view = (await http().get(base).set(her.auth).expect(200)).body;
    expect(view.summary).toMatchObject({ count: 3, averageIntervalSeconds: 600, averageDurationSeconds: 65 });
    expect(view.patternReachesLimit).toBeNull();
    expect(view.rule).toBeNull();
    expect(view.guidance.body).toMatch(/cannot tell you that you can wait/i);
  });

  it('offers the default checklist once, keeps her own lines, and lists the calendar and overview from her own records', async () => {
    const her = await account();
    const pregnancyId = await pregnancyOf(her);
    const base = `/health/pregnancy/${pregnancyId}`;
    expect((await http().post(`${base}/plan-items/default-checklist`).set(her.auth).expect(201)).body.data.length).toBeGreaterThan(5);
    await http().post(`${base}/plan-items/default-checklist`).set(her.auth).expect(409);
    const line = (await http().post(`${base}/plan-items`).set(her.auth).send({ kind: 'BIRTH_PLAN', section: 'Pain relief', text: 'I would like to move around' }).expect(201)).body;
    await http().patch(`${base}/plan-items/${line.id}`).set(her.auth).send({ done: true, expectedRevision: line.revision }).expect(200);
    expect((await http().get(`${base}/plan-items`).query({ kind: 'BIRTH_PLAN' }).set(her.auth).expect(200)).body.data).toHaveLength(1);
    await http().post('/health/appointments').set(her.auth).send({ kind: 'ANTENATAL', title: 'Midwife', day: ago(-5), pregnancyId }).expect(201);
    await http().post(`${base}/milestones`).set(her.auth).send({ title: 'Heard the heartbeat', day: ago(30) }).expect(201);
    await http().post('/health/measurements').set(her.auth).send({ type: 'WEIGHT', value: 62.5, unit: 'kg', measuredOn: { value: ago(3), precision: 'DAY' } }).expect(201);
    const calendar = (await http().get(`${base}/calendar`).set(her.auth).expect(200)).body.data as Array<{ type: string }>;
    expect(calendar.map((i) => i.type)).toEqual(['MILESTONE', 'APPOINTMENT']);
    const overview = (await http().get(`${base}/overview`).set(her.auth).expect(200)).body;
    expect(overview.weight).toEqual([expect.objectContaining({ value: 62.5, unit: 'kg' })]);
    expect(overview.upcomingAppointments).toHaveLength(1);
    expect(overview.note).toMatch(/Nothing here says that a value is normal/);
  });

  it('lets nobody else read, change or add to her records, and tells her nothing about whether they exist', async () => {
    const her = await account();
    const other = await account();
    const pregnancyId = await pregnancyOf(her);
    const appointment = (await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'Private', day: ago(-2) }).expect(201)).body;
    await http().get(`/health/appointments/${appointment.id}`).set(other.auth).expect(404);
    await http().delete(`/health/appointments/${appointment.id}`).set(other.auth).expect(404);
    await http().post('/health/appointments').set(other.auth).send({ kind: 'ANTENATAL', title: 'x', day: ago(-2), pregnancyId }).expect(404);
    for (const path of ['movement-sessions', 'contractions', 'plan-items', 'calendar', 'overview']) await http().get(`/health/pregnancy/${pregnancyId}/${path}`).set(other.auth).expect(404);
    await http().post(`/health/pregnancy/${pregnancyId}/contractions`).set(other.auth).send({ startedAt: iso(5), endedAt: iso(4) }).expect(404);
    await http().get('/health/appointments').expect(401);
  });
});
