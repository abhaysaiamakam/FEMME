import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RoutineProvider } from '../src/modules/proactive/providers/routine.provider.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/** Phone signals and her own usual (M17.1, M17.2). Synthetic data only. */
describe('behaviour signals (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  let policyId = '';
  let createdPolicy: string | null = null;
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => dayIn(new Date(Date.now() - days * 86_400_000), 'UTC');
  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.create({ data: { userId: created.userId, timeZone: 'UTC', language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const consent = (auth: object) => http().post('/consent/grant').set(auth as never).send({ policyId, accepted: true }).expect(201);
  const nights = Array.from({ length: 35 }, (_, i) => ({ day: ago(i + 1), signal: 'NIGHT_MINUTES', value: i < 7 ? 110 : 30 }));

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const active = await prisma.consentPolicy.findFirst({ where: { purposeKey: 'BEHAVIOURAL_SIGNALS', status: 'ACTIVE' } });
    const made = active ?? (await prisma.consentPolicy.create({
      data: { type: 'DEVICE_DATA_PROCESSING', purposeKey: 'BEHAVIOURAL_SIGNALS', version: `e2e-behaviour-${Date.now()}`, title: 'Test only', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) },
    }));
    createdPolicy = active ? null : made.id;
    policyId = made.id;
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (createdPolicy) await prisma.consentPolicy.delete({ where: { id: createdPolicy } });
    await app.close();
  });

  it('takes nothing without consent and a switched-on signal, then notices a change from her own usual, for her only', async () => {
    const her = await account();
    const send = (days: object[]) => http().post('/health/behaviour/days').set(her.auth).send({ days });
    await http().put('/health/behaviour/signals').set(her.auth).send({ platform: 'ANDROID', enabled: ['NIGHT_MINUTES'] }).expect(403);
    await send(nights).expect(403);
    await consent(her.auth);
    await send(nights).expect(403); // consented, but the signal is off
    await http().put('/health/behaviour/signals').set(her.auth).send({ platform: 'IOS', enabled: ['NIGHT_MINUTES'] }).expect(400);
    await http().put('/health/behaviour/signals').set(her.auth).send({ platform: 'ANDROID', enabled: ['NIGHT_MINUTES'] }).expect(200);
    for (const bad of [{ day: ago(1), signal: 'NIGHT_MINUTES', value: 2000 }, { day: ago(-2), signal: 'NIGHT_MINUTES', value: 1 }, { day: ago(1), signal: 'NIGHT_MINUTES', value: 1, category: 'SOCIAL' }, { day: ago(1), signal: 'NIGHT_MINUTES', value: 1, app: 'name' }]) {
      await send([bad]).expect(400);
    }
    await send(nights).expect(201);
    await send(nights).expect(201); // sent twice, kept once
    expect(await prisma.behaviourDay.count({ where: { userId: her.id } })).toBe(35);
    const [change] = (await http().get('/health/behaviour/changes').set(her.auth).expect(200)).body.changes;
    expect(change).toMatchObject({ signal: 'NIGHT_MINUTES', state: 'HIGHER', usual: 30, recent: 110 });

    const found = await app.get(RoutineProvider).detect({ userId: her.id, now: new Date(), timeZone: 'UTC', language: 'en', cfg: {} as never, kinds: new Set(['ROUTINE_CHANGE']) as never });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'ROUTINE_CHANGE', params: { topic: 'NIGHT_USE' } });

    const other = await account();
    await consent(other.auth);
    expect((await http().get('/health/behaviour/days').set(other.auth).expect(200)).body.data).toEqual([]);
    expect((await http().delete('/health/behaviour/days').set(her.auth).expect(200)).body).toEqual({ deleted: 35 });
  });

  it('asks before her steps join her activity log, and then adds by itself only if she said so', async () => {
    const her = await account();
    await consent(her.auth);
    await http().put('/health/behaviour/signals').set(her.auth).send({ platform: 'IOS', enabled: ['STEPS'] }).expect(200);
    const send = (days: object[]) => http().post('/health/behaviour/days').set(her.auth).send({ days }).expect(201);
    const logged = () => prisma.activityEntry.findMany({ where: { userId: her.id }, orderBy: { startedOn: 'asc' } });

    await send([{ day: ago(1), signal: 'STEPS', value: 6200 }]);
    expect(await logged()).toEqual([]); // counted is not logged
    expect((await http().get('/health/behaviour/steps').set(her.auth).expect(200)).body).toEqual({ suggestion: { day: ago(1), steps: 6200 }, addAutomatically: false });
    expect((await http().get('/health/today').set(her.auth).expect(200)).body.cards.map((c: { key: string }) => c.key)).toContain('steps');

    const add = (body: object) => http().post('/health/behaviour/steps/add').set(her.auth).send(body).expect(201);
    await add({ day: ago(1) });
    await add({ day: ago(1) });
    expect(await logged()).toMatchObject([{ name: 'Walking', steps: 6200, source: 'DEVICE_IMPORTED', inputChannel: 'CONNECTED_DATA' }]);
    expect((await http().get('/health/behaviour/steps').set(her.auth).expect(200)).body.suggestion).toBeNull();

    // her own number is hers, not the phone's; "always" then adds finished days only, and never brings back a deleted one
    await send([{ day: ago(2), signal: 'STEPS', value: 4000 }]);
    await add({ day: ago(2), steps: 4500, always: true });
    expect((await logged())[0]).toMatchObject({ steps: 4500, source: 'USER_ENTERED' });
    await send([{ day: ago(3), signal: 'STEPS', value: 3000 }, { day: ago(0), signal: 'STEPS', value: 100 }]);
    expect((await logged()).map((e) => e.steps)).toEqual([3000, 4500, 6200]);
    await prisma.activityEntry.delete({ where: { id: (await logged())[0].id } });
    await send([{ day: ago(3), signal: 'STEPS', value: 3100 }]);
    expect((await logged()).map((e) => e.steps)).toEqual([4500, 6200]);

    // typed by her, without any phone signal
    await http().post('/health/activities').set(her.auth).send({ name: 'Evening walk', steps: 1200, startedOn: { precision: 'DAY', value: ago(0) } }).expect(201);
  });
});
