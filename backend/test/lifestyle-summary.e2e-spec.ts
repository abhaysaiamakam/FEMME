import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { GoalProgressService } from '../src/modules/lifestyle-summary/goal-progress.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/** H4 stage C (M17.3): activity consistency, lifestyle observations and goal progress. Counts of her own records; nothing is judged. Synthetic data only. */
describe('Lifestyle summaries and goal progress (e2e, H4 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => dayIn(new Date(Date.now() - days * 86_400_000), 'UTC');
  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.create({ data: { userId: created.userId, timeZone: 'UTC', language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const on = (value: string) => ({ value, precision: 'DAY' });
  const active = (her: Her, day: string, minutes?: number, name = 'Walk') => http().post('/health/activities').set(her.auth).send({ name, startedOn: on(day), ...(minutes ? { durationMinutes: minutes } : {}) }).expect(201);
  const get = (her: Her, path: string) => http().get(`/health/lifestyle/${path}`).set(her.auth);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('counts her active days and minutes week by week against the period before, sets no target and judges nothing', async () => {
    const her = await account();
    await active(her, ago(1), 30);
    await active(her, ago(1), 20, 'Yoga'); // same day: one active day
    await active(her, ago(3), 45);
    await active(her, ago(10)); // no minutes
    await active(her, ago(40), 25); // the period before
    await active(her, ago(200), 25); // outside both
    await http().post('/health/activities').set(her.auth).send({ name: 'Undated walk', startedOn: { value: null, precision: 'UNKNOWN' } }).expect(201);
    const body = (await get(her, 'activity-consistency?days=30').expect(200)).body;
    expect(body.period).toEqual({ from: ago(29), to: ago(0), days: 30 });
    expect(body).toMatchObject({ activeDays: 3, entries: 4, minutesRecorded: 95, entriesWithoutMinutes: 1, undatedEntries: 1, incomplete: false });
    expect(body.previous).toMatchObject({ activeDays: 1, entries: 1, minutesRecorded: 25 });
    expect(body.weeks.reduce((sum: number, week: { activeDays: number }) => sum + week.activeDays, 0)).toBe(3);
    expect(body.weeks[0].from).toBe(ago(29));
    expect(body.note).toMatch(/not a missed day/);
    expect(JSON.stringify({ ...body, note: '' })).not.toMatch(/\b(streak|goal|target|good|poor|great|should|behind|missed your)\b/i);
    expect((await get(her, 'activity-consistency').expect(200)).body.period.days).toBe(30);
  });

  it('refuses a period it does not offer, and a request without an account', async () => {
    const her = await account();
    for (const days of ['0', '5', '365', 'x']) {
      await get(her, `activity-consistency?days=${days}`).expect(400);
      await get(her, `observations?days=${days}`).expect(400);
    }
    await http().get('/health/lifestyle/observations').expect(401);
    await http().get('/health/lifestyle/goal-progress').expect(401);
  });

  it('shows only her own entries, not another woman\'s', async () => {
    const her = await account();
    const other = await account();
    await active(other, ago(1), 60);
    expect((await get(her, 'activity-consistency').expect(200)).body).toMatchObject({ activeDays: 0, entries: 0, minutesRecorded: 0 });
  });

  it('reads each everyday log by the days she recorded it, with her sleep durations only as she wrote them', async () => {
    const her = await account();
    const post = (path: string, body: object) => http().post(path).set(her.auth).send(body).expect(201);
    await post('/health/sleep', { startedOn: on(ago(2)), durationMinutes: 420 });
    await post('/health/sleep', { startedOn: on(ago(4)), durationMinutes: 480 });
    await post('/health/sleep', { startedOn: on(ago(5)), quality: 'GOOD' }); // no duration
    await post('/health/hydration', { amount: 1, unit: 'L', occurredOn: on(ago(1)) });
    await post('/health/food', { mealType: 'LUNCH', description: 'Synthetic lunch', occurredOn: on(ago(1)) });
    await post('/health/food', { mealType: 'DINNER', description: 'Synthetic dinner', occurredOn: on(ago(1)) });
    await post('/health/check-ins', { kind: 'MOOD', rating: 4, occurredOn: on(ago(3)) });
    await post('/health/check-ins', { kind: 'MOOD', rating: 3, occurredOn: on(ago(45)) });
    const body = (await get(her, 'observations?days=30').expect(200)).body;
    expect(body.logs.sleep).toMatchObject({ recordedDays: 3, entries: 3, averageMinutes: 450, previousRecordedDays: 0 });
    expect(body.logs.drinks).toMatchObject({ recordedDays: 1, entries: 1 });
    expect(body.logs.food).toMatchObject({ recordedDays: 1, entries: 2 });
    expect(body.logs.checkIns).toMatchObject({ recordedDays: 1, entries: 1, previousRecordedDays: 1 });
    expect(body.logs.activity).toMatchObject({ recordedDays: 0, entries: 0 });
    const text = JSON.stringify({ ...body, note: '' });
    expect(text).not.toMatch(/Synthetic (lunch|dinner)/);
    expect(text).not.toMatch(/\b(streak|target|good|poor|great|should|behind|healthy|unhealthy)\b/i);
    expect(body.note).toMatch(/Nothing here is a target, a score or advice/);
  });

  it('counts the records she added that relate to each active goal, leaves out her own and the sensitive goal, and ignores set-aside copies', async () => {
    const her = await account();
    const goal = (body: object) => http().post('/health/profile/me/goals').set(her.auth).send(body).expect(201);
    const symptoms = await goal({ goalKey: 'TRACK_SYMPTOMS' });
    await goal({ goalKey: 'STAY_ACTIVE' });
    await goal({ goalKey: 'PLAN_PREGNANCY' });
    await goal({ goalKey: 'OTHER', customText: 'My own goal' });
    const archived = await goal({ goalKey: 'NOTICE_SLEEP' });
    await http().patch(`/health/profile/me/goals/${archived.body.id}`).set(her.auth).send({ status: 'ARCHIVED', expectedRevision: archived.body.revision }).expect(200);
    const kept = (await http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', severity: 'MILD', startedOn: on(ago(2)) }).expect(201)).body;
    const copy = (await http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', severity: 'MILD', startedOn: on(ago(2)) }).expect(201)).body;
    await http().post('/health/duplicates/decisions').set(her.auth).send({ type: 'SYMPTOM', recordIds: [kept.id, copy.id], keptId: kept.id, choice: 'SAME_THING' }).expect(201);
    await active(her, ago(1), 30);
    await active(her, ago(2), 30);
    const body = (await get(her, 'goal-progress').expect(200)).body;
    const by = (key: string) => body.goals.find((g: { goalKey: string }) => g.goalKey === key);
    expect(by('TRACK_SYMPTOMS')).toMatchObject({ goalId: symptoms.body.id, records: { about: 'symptoms', recordedInPeriod: 1 } });
    expect(by('STAY_ACTIVE').records).toEqual({ about: 'activity', recordedInPeriod: 2 });
    expect(by('PLAN_PREGNANCY').records).toBeNull();
    expect(by('OTHER').records).toBeNull();
    expect(by('NOTICE_SLEEP')).toBeUndefined();
    expect(body.goals).toHaveLength(4);
    expect(body.period.days).toBe(30);
    expect(JSON.stringify({ ...body, note: '' })).not.toMatch(/My own goal|\b(good|poor|great|behind|on track|off track|well|failure)\b/i);
    expect(body.note).toMatch(/does not say how you are doing/);
    const other = await account();
    expect((await get(other, 'goal-progress').expect(200)).body.goals).toEqual([]);
  });
  it('counts the doses she marked for a medication routine, by when she recorded them, and no one else\'s', async () => {
    const her = await account();
    const other = await account();
    const mark = async (who: Her) => {
      const medicine = (await http().post('/health/medications').set(who.auth).send({ name: 'Synthetic tablet' }).expect(201)).body;
      return (await http().post(`/health/medications/${medicine.id}/doses`).set(who.auth).send({ status: 'TAKEN', takenAt: new Date().toISOString() }).expect(201)).body;
    };
    await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'MEDICATION_ROUTINE' }).expect(201);
    expect((await get(her, 'goal-progress').expect(200)).body.goals[0].records).toEqual({ about: 'medicineDoses', recordedInPeriod: 0 });
    await mark(her);
    await mark(her);
    await mark(other);
    expect((await get(her, 'goal-progress').expect(200)).body.goals[0].records).toEqual({ about: 'medicineDoses', recordedInPeriod: 2 });
    expect(await app.get(GoalProgressService).count(her.id, 'medicineDoses', new Date(Date.now() + 60_000))).toBe(0);
  });
  it('says, of a goal an item rests on, its revision and whether it is still active, for her own goals only', async () => {
    const her = await account();
    const other = await account();
    const goal = (await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'STAY_ACTIVE' }).expect(201)).body;
    const service = app.get(GoalProgressService);
    expect(await service.goalStates(her.id, [goal.id, 'nothing'])).toEqual(new Map([[goal.id, { revision: 1, open: true }]]));
    expect((await service.goalStates(other.id, [goal.id])).size).toBe(0);
    await http().patch(`/health/profile/me/goals/${goal.id}`).set(her.auth).send({ status: 'ARCHIVED', expectedRevision: 1 }).expect(200);
    expect(await service.goalStates(her.id, [goal.id])).toEqual(new Map([[goal.id, { revision: 2, open: false }]]));
  });
});
