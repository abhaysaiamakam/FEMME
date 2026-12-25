import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';

/** The labelled first estimate (owner decision, 2026-12-23). Synthetic data only. */
describe('first cycle estimate (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  let policyId = '';
  let createdPolicy: string | null = null;
  const saved = process.env.FEMME_DEMO;
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  async function woman(consented = true) {
    const user = await createVerifiedAccount(app, prisma);
    users.push(user.userId);
    const auth = { Authorization: `Bearer ${(await login(app, user)).accessToken}` };
    if (consented) {
      await http().post('/consent/grant').set(auth).send({ policyId, accepted: true }).expect(201);
    }
    return auth;
  }
  const period = (auth: Record<string, string>, days: number) => http().post('/health/cycles').set(auth).send({ periodStart: ago(days) }).expect(201);
  const estimate = async (auth: Record<string, string>) => (await http().get('/health/cycle-predictions/first-estimate').set(auth).expect(200)).body;
  const says = (auth: Record<string, string>, length: number) => http().put('/health/profile/me/reproductive-history').set(auth).send({ usualCycleLengthDays: length });

  beforeAll(async () => {
    process.env.FEMME_DEMO = 'on';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const active = await prisma.consentPolicy.findFirst({ where: { purposeKey: 'CYCLE_PREDICTION', status: 'ACTIVE' } });
    const made = active ?? (await prisma.consentPolicy.create({
      data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-first-${Date.now()}`, title: 'Test only', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) },
    }));
    createdPolicy = active ? null : made.id;
    policyId = made.id;
  }, 180_000);
  afterAll(async () => {
    if (saved === undefined) delete process.env.FEMME_DEMO; else process.env.FEMME_DEMO = saved;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (createdPolicy) await prisma.consentPolicy.delete({ where: { id: createdPolicy } });
    await app.close();
  });

  it('assumes no length: with one period and no stated length it gives her cycle day and asks for more', async () => {
    const her = await woman();
    expect((await estimate(her)).status).toBe('NO_PERIOD_RECORDED');
    await period(her, 10);
    expect(await estimate(her)).toMatchObject({ status: 'NO_USUAL_LENGTH', cycleDay: 11, periodDatesStillNeeded: 3, window: null });
  });

  it('gives a window from the length she said, labelled, with no fertile window, and stops once her history can do better', async () => {
    const her = await woman();
    await period(her, 10);
    await says(her, 30).expect(200);
    const body = await estimate(her);
    expect(body).toMatchObject({ status: 'ESTIMATE', basis: 'HER_STATED_CYCLE_LENGTH', window: { from: ago(-16), to: ago(-24) } });
    expect(body.message).toMatch(/what you told us.*not clinically reviewed.*contraception/);
    expect(JSON.stringify(body)).not.toMatch(/fertil|ovulat/i);
    for (const days of [40, 70, 100]) await period(her, days);
    expect(await estimate(her)).toMatchObject({ status: 'USE_PREDICTION', window: null });
  });

  it('gives nothing without consent, during a pregnancy, on hormonal contraception, once the dates passed, for another woman, or outside the demonstration', async () => {
    expect((await estimate(await woman(false))).status).toBe('CONSENT_NEEDED');
    const passed = await woman();
    await period(passed, 60);
    await says(passed, 28).expect(200);
    expect((await estimate(passed)).status).toBe('DATE_PASSED');
    const pill = await woman();
    await period(pill, 5);
    await says(pill, 28).expect(200);
    await http().post('/health/profile/me/contraception').set(pill).send({ method: 'COMBINED_PILL', isCurrent: true, startedOn: { value: ago(90), precision: 'DAY' } }).expect(201);
    expect((await estimate(pill)).status).toBe('HORMONAL_CONTRACEPTION');
    const pregnant = await woman();
    await period(pregnant, 40);
    await says(pregnant, 28).expect(200);
    await http().post('/health/profile/me/pregnancies').set(pregnant).send({ status: 'ONGOING' }).expect(201);
    expect((await estimate(pregnant)).status).toBe('NOT_WHILE_PREGNANT');
    expect((await estimate(await woman())).status).toBe('NO_PERIOD_RECORDED');
    await says(await woman(), 14).expect(400);
    process.env.FEMME_DEMO = 'off';
    expect((await estimate(passed)).status).toBe('UNAVAILABLE');
    process.env.FEMME_DEMO = 'on';
  });
});
