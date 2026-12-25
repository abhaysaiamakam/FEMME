import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/** Her Today view (owner decision, 2026-12-23). Synthetic data only. */
describe('Today view (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const ahead = (days: number) => dayIn(new Date(Date.now() + days * 86_400_000), 'UTC');
  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
  };
  const today = async (auth: { Authorization: string }) => (await http().get('/health/today').set(auth).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('needs sign-in, and gives a new woman an empty, usable view with urgent help always there', async () => {
    await http().get('/health/today').expect(401);
    const view = await today(await account());
    expect(view).toMatchObject({ stage: 'UNSET', cards: [], unavailable: [] });
    expect(view.quickActions.length).toBeGreaterThan(0);
    expect(view.pinned.map((item: { key: string }) => item.key)).toContain('urgent-help');
  });

  it('shows her own visit and pregnancy, no cycle card while pregnant, and nothing of hers to another woman', async () => {
    const her = await account();
    await http().post('/health/appointments').set(her).send({ kind: 'OTHER', title: 'Check-up', day: ahead(3) }).expect(201);
    await http().post('/health/profile/me/pregnancies').set(her).send({ status: 'ONGOING' }).expect(201);
    const view = await today(her);
    const keys = view.cards.map((card: { key: string }) => card.key);
    expect(keys).toEqual(['coming-up', 'pregnancy']);
    expect(view.cards[0].data.visits).toEqual([expect.objectContaining({ day: ahead(3) })]);
    expect(view.cards[1].data.state).toBe('NO_BASIS');
    expect((await today(await account())).cards).toEqual([]);
  });
});
