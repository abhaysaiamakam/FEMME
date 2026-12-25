import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** H3 stage D: her appointments on her own timeline, and the birth she ended a pregnancy with (TML-001). Synthetic data only. */
interface Item { id: string; type: string; title: string; summary: string | null; date: { value: string | null; precision: string } | null; history: { recordType: string; recordId: string } | null }

describe('timeline appointments (e2e, H3 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const woman = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const headers = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
    return {
      headers,
      get: (path: string) => request(app.getHttpServer()).get(path).set(headers),
      post: (path: string, body: object) => request(app.getHttpServer()).post(path).set(headers).send(body),
    };
  };
  const items = async (her: Awaited<ReturnType<typeof woman>>, query = '') => (await her.get(`/health/timeline?limit=100${query}`).expect(200)).body.data as Item[];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);
  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('shows her visits with what she recorded about them, never that one happened when she has not said so, and only to her', async () => {
    const her = await woman();
    const planned = (await her.post('/health/appointments', { kind: 'POSTPARTUM', title: 'Six-week check', day: '2026-03-01' }).expect(201)).body;
    const done = (await her.post('/health/appointments', { kind: 'ANTENATAL', title: 'Scan', day: '2026-02-01' }).expect(201)).body;
    await request(app.getHttpServer()).patch(`/health/appointments/${done.id}`).set(her.headers).send({ status: 'ATTENDED', expectedRevision: done.revision }).expect(200);
    const cancelled = (await her.post('/health/appointments', { kind: 'OTHER', title: 'Dentist', day: '2026-02-10' }).expect(201)).body;
    await request(app.getHttpServer()).patch(`/health/appointments/${cancelled.id}`).set(her.headers).send({ status: 'CANCELLED', expectedRevision: cancelled.revision }).expect(200);

    const shown = await items(her, '&domains=appointments');
    expect(shown.map((i) => [i.type, i.title, i.summary, i.date?.value])).toEqual([
      ['APPOINTMENT', 'Appointment planned', 'Six-week check', '2026-03-01'],
      ['APPOINTMENT', 'Appointment cancelled', 'Dentist', '2026-02-10'],
      ['APPOINTMENT', 'Appointment attended', 'Scan', '2026-02-01'],
    ]);
    expect(shown[0].history).toMatchObject({ recordId: planned.id });
    expect((await items(await woman(), '&domains=appointments'))).toEqual([]);
    // deleting the visit removes it from the timeline
    await request(app.getHttpServer()).delete(`/health/appointments/${planned.id}`).set(her.headers).expect(200);
    expect((await items(her, '&domains=appointments')).length).toBe(2);
  });

  it('keeps the birth on the timeline as the pregnancy ended, and keeps feeds, counts and contractions off it', async () => {
    const her = await woman();
    const pregnancy = (await her.post('/health/profile/me/pregnancies', { status: 'ENDED', startedOn: { value: '2025-05-01', precision: 'DAY' }, endedOn: { value: '2026-01-28', precision: 'DAY' }, outcome: 'LIVE_BIRTH', plurality: 1, deliveryMode: 'VAGINAL' }).expect(201)).body;
    await her.post('/health/feeding', { kind: 'BREAST', day: '2026-02-01', side: 'LEFT', durationMinutes: 10, note: 'FEEDWORD' }).expect(201);
    await her.post(`/health/pregnancy/${pregnancy.id}/movement-sessions`, { startedAt: '2025-12-01T20:00:00.000Z', endedAt: '2025-12-01T20:30:00.000Z', movements: 10 }).expect(201);
    const all = await items(her);
    expect(all.some((i) => i.type === 'MILESTONE_ENDED')).toBe(true);
    expect(JSON.stringify(all)).not.toContain('FEEDWORD');
    expect(all.map((i) => i.type)).not.toEqual(expect.arrayContaining(['FEEDING', 'MOVEMENT']));
    expect(all.every((i) => !/feed|movement|contraction/i.test(i.type))).toBe(true);
  });
});
