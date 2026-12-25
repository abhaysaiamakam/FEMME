import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** Her year with FEMME. Synthetic data only. */
describe('yearly wrap (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const year = new Date().getUTCFullYear();
  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.create({ data: { userId: created.userId, timeZone: 'UTC', language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('counts her own records for the year, for her only', async () => {
    const her = await account();
    const other = await account();
    for (const [amount, at] of [[250, `${year}-01-05`], [300, `${year - 1}-03-01`]] as const) {
      await http().post('/health/hydration').set(her.auth).send({ drink: 'WATER', amount, unit: 'ml', occurredOn: { precision: 'DAY', value: at } }).expect(201);
    }
    const mine = (await http().get('/health/wrap').set(her.auth).expect(200)).body;
    expect(mine).toMatchObject({ year, short: true, share: { daysShownUp: 1, monthsShownUp: 1 } });
    expect(mine.garden).toEqual([expect.objectContaining({ plant: 'POND', stage: 'SEED', months: 1 })]);
    expect((await http().get(`/health/wrap?year=${year - 1}`).set(her.auth).expect(200)).body.share.daysShownUp).toBe(1);
    expect((await http().get('/health/wrap').set(other.auth).expect(200)).body.garden).toEqual([]);
    for (const bad of ['1999', String(year + 1), 'x']) await http().get(`/health/wrap?year=${bad}`).set(her.auth).expect(400);
    await http().get('/health/wrap').expect(401);
  });
});
