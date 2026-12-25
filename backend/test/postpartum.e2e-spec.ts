import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/**
 * H3 stage C: FeedingEntry (the feeding log), the recovery overview after a birth, and the postpartum window of a safety rule. Synthetic data only.
 * The birth is the ended pregnancy she recorded: there is no second birth record.
 */
describe('Postpartum (e2e, H3 stage C)', () => {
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
  const gave = async (her: Her, daysAgo: number, outcome = 'LIVE_BIRTH') =>
    (await http().post('/health/profile/me/pregnancies').set(her.auth).send({ status: 'ENDED', startedOn: { value: ago(daysAgo + 270), precision: 'DAY' }, endedOn: { value: ago(daysAgo), precision: 'DAY' }, outcome, ...(outcome === 'LIVE_BIRTH' ? { plurality: 1, gestationWeeksAtEnd: 39, deliveryMode: 'VAGINAL' } : { gestationWeeksAtEnd: 8 }) }).expect(201)).body.id as string;
  const postpartumRules = [
    { key: 'pp-bleeding', version: 1, parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-postpartum-bleeding', subject: 'bleeding', intensityAtLeast: 'HEAVY', whilePostpartumWithinDays: 84 } },
    { key: 'pp-fever', version: 1, parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-fever', subject: 'symptom', terms: ['FEVER'], whilePostpartumWithinDays: 84 } },
    { key: 'pp-chest', version: 1, parameters: { format: 'safety-rule/1', level: 'EMERGENCY_NOW', guidanceContentKey: 'safety-chest-breathing', subject: 'symptom', terms: ['CHEST_PAIN', 'BREATHLESSNESS'], whilePostpartumWithinDays: 84 } },
    { key: 'pp-mood', version: 1, parameters: { format: 'safety-rule/1', level: 'SAME_DAY', guidanceContentKey: 'safety-postpartum-mood', subject: 'checkin', checkInKind: 'MOOD', ratingAtMost: 1, whilePostpartumWithinDays: 84 } },
  ];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps feeds as she gave them, with the unit she used, and refuses what does not fit a kind of feed', async () => {
    const her = await account();
    const breast = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0), startTime: '06:30', side: 'LEFT', durationMinutes: 15 }).expect(201)).body;
    expect(breast).toMatchObject({ kind: 'BREAST', side: 'LEFT', durationMinutes: 15, amount: null, concern: false, guidance: null, source: 'USER_ENTERED', verification: 'UNVERIFIED' });
    const expressed = (await http().post('/health/feeding').set(her.auth).send({ kind: 'EXPRESSED_MILK', day: ago(0), amount: 120, amountUnit: 'ML' }).expect(201)).body;
    expect(expressed).toMatchObject({ amount: 120, amountUnit: 'ML' });
    await http().post('/health/feeding').set(her.auth).send({ kind: 'FORMULA', day: ago(0), amount: 3.5, amountUnit: 'FL_OZ' }).expect(201);
    for (const bad of [
      { kind: 'BREAST', day: ago(0), amount: 10, amountUnit: 'ML' },
      { kind: 'FORMULA', day: ago(0) },
      { kind: 'FORMULA', day: ago(0), amount: 90 },
      { kind: 'FORMULA', day: ago(0), amount: 90, amountUnit: 'ML', side: 'LEFT' },
      { kind: 'BREAST', day: ago(-5) },
      { kind: 'BREAST', day: ago(0), startTime: '25:00' },
      { kind: 'BREAST', day: ago(0), durationMinutes: 0 },
      { kind: 'FORMULA', day: ago(0), amount: 0, amountUnit: 'ML' },
      { kind: 'SOLIDS', day: ago(0) },
    ]) await http().post('/health/feeding').set(her.auth).send(bad).expect(400);
    expect((await http().get('/health/feeding').query({ kind: 'BREAST' }).set(her.auth).expect(200)).body.data).toHaveLength(1);
    // units are kept apart: millilitres and fluid ounces are never added or converted
    const daily = (await http().get('/health/feeding/daily').query({ from: ago(0), to: ago(0) }).set(her.auth).expect(200)).body;
    expect(daily.data).toHaveLength(1);
    expect(daily.data[0]).toMatchObject({ feeds: 3, breast: { feeds: 1, minutes: 15 }, concerns: 0 });
    expect(daily.data[0].amounts).toEqual([{ kind: 'EXPRESSED_MILK', unit: 'ML', total: 120 }, { kind: 'FORMULA', unit: 'FL_OZ', total: 3.5 }]);
    expect(JSON.stringify(daily.data)).not.toMatch(/\b(enough|healthy|normal)\b/i);
  });

  it('always shows urgent guidance when she says she is worried, on the answer and on every later read, and never for a feed alone', async () => {
    const her = await account();
    const worried = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0), side: 'RIGHT', durationMinutes: 5, concern: true, note: 'Sore and warm' }).expect(201)).body;
    expect(worried.guidance.body).toMatch(/contact your midwife, doctor, health visitor or maternity unit now/i);
    expect(worried.guidance.body).toMatch(/do not wait/i);
    expect(JSON.stringify(worried)).not.toMatch(/\bnormal\b/i);
    expect((await http().get(`/health/feeding/${worried.id}`).set(her.auth).expect(200)).body.guidance).not.toBeNull();
    expect((await http().get('/health/feeding').set(her.auth).expect(200)).body.data[0].guidance).not.toBeNull();
    expect((await http().get('/health/feeding/daily').set(her.auth).expect(200)).body.data[0].concerns).toBe(1);
  });

  it('is only hers: another account sees and deletes nothing, and a deleted feed is gone', async () => {
    const her = await account();
    const other = await account();
    const made = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0) }).expect(201)).body;
    await http().get(`/health/feeding/${made.id}`).set(other.auth).expect(404);
    await http().delete(`/health/feeding/${made.id}`).set(other.auth).expect(404);
    expect((await http().get('/health/feeding').set(other.auth).expect(200)).body.data).toEqual([]);
    await http().get('/health/feeding').expect(401);
    await http().delete(`/health/feeding/${made.id}`).set(her.auth).expect(200);
    await http().get(`/health/feeding/${made.id}`).set(her.auth).expect(404);
  });

  it('ties feeds to the pregnancy that ended in a birth, never to one the request names', async () => {
    const her = await account();
    const none = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0) }).expect(201)).body;
    expect(none.pregnancyId).toBeNull();
    const pregnancyId = await gave(her, 20);
    const after = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0), pregnancyId: 'someone-elses' }).expect(400)).body;
    expect(JSON.stringify(after)).not.toContain('someone-elses-record');
    const tied = (await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(0) }).expect(201)).body;
    expect(tied.pregnancyId).toBe(pregnancyId);
  });

  it('shows her recovery from the birth she recorded, from her own records, with nothing judged, and nothing after a loss', async () => {
    const her = await account();
    await http().get('/health/postpartum/overview').set(her.auth).expect(404);
    const lossHer = await account();
    await gave(lossHer, 30, 'MISCARRIAGE');
    await http().get('/health/postpartum/overview').set(lossHer.auth).expect(404);
    const pregnancyId = await gave(her, 20);
    await http().post('/health/appointments').set(her.auth).send({ kind: 'POSTPARTUM', title: 'Postnatal check', day: ago(-20), pregnancyId }).expect(201);
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Tiredness', severity: 'MILD', startedOn: { value: ago(3), precision: 'DAY' } }).expect(201);
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Old ache', severity: 'MILD', startedOn: { value: ago(60), precision: 'DAY' } }).expect(201);
    await http().post('/health/feeding').set(her.auth).send({ kind: 'BREAST', day: ago(1), durationMinutes: 10 }).expect(201);
    const view = (await http().get('/health/postpartum/overview').set(her.auth).expect(200)).body;
    expect(view.birth).toMatchObject({ pregnancyId, daysSince: 20, outcome: 'LIVE_BIRTH', deliveryMode: 'VAGINAL', plurality: 1, gestationWeeksAtEnd: 39 });
    expect(view.recovery.symptoms.map((s: { name: string }) => s.name)).toEqual(['Tiredness']);
    expect(view.appointments).toHaveLength(1);
    expect(view.feeding.days[0]).toMatchObject({ feeds: 1 });
    expect(view.note).toMatch(/nothing here says that a value is normal/i);
    expect(view.note).toMatch(/contact your midwife, doctor or maternity unit now/i);
    await http().get('/health/postpartum/overview').expect(401);
    // another account sees none of it
    await http().get('/health/postpartum/overview').set((await account()).auth).expect(404);
  });

  it('answers fever, chest pain, breathlessness and a very low mood after a birth, and never outside the window or without a birth', async () => {
    vi.spyOn(app.get(RuleRegistryService), 'approvedSafetyRules').mockResolvedValue(postpartumRules as never);
    const symptom = (her: Her, name: string, termCode: string) => http().post('/health/symptoms').set(her.auth).send({ name, termCode, severity: 'MODERATE', startedOn: { value: ago(0), precision: 'DAY' } });
    const checkIn = (her: Her, rating: number) => http().post('/health/check-ins').set(her.auth).send({ kind: 'MOOD', rating, occurredAt: new Date(Date.now() - 3_600_000).toISOString() });
    const recent = await account();
    await gave(recent, 10);
    expect((await symptom(recent, 'Fever', 'FEVER').expect(201)).body.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY' });
    expect((await symptom(recent, 'Breathless', 'BREATHLESSNESS').expect(201)).body.safety).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW' });
    expect((await symptom(recent, 'Chest pain', 'CHEST_PAIN').expect(201)).body.safety.matches[0].ruleKey).toBe('pp-chest');
    const low = (await checkIn(recent, 1).expect(201)).body;
    expect(low.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY', matches: [{ ruleKey: 'pp-mood', guidanceContentKey: 'safety-postpartum-mood' }] });
    expect((await checkIn(recent, 2).expect(201)).body.safety.state).not.toBe('MATCHED');
    expect((await http().post('/health/check-ins').set(recent.auth).send({ kind: 'ENERGY', rating: 1, occurredAt: new Date(Date.now() - 3_600_000).toISOString() }).expect(201)).body.safety.state).not.toBe('MATCHED');
    expect((await http().post('/health/check-ins/quick').set(recent.auth).send({ kind: 'MOOD', rating: 1, occurredAt: new Date(Date.now() - 3_600_000).toISOString() }).expect(201)).body.safety.state).toBe('MATCHED');
    // a change to an earlier check-in is checked as well
    const changed = (await http().patch(`/health/check-ins/${(await checkIn(recent, 4).expect(201)).body.id}`).set(recent.auth).send({ rating: 1, expectedRevision: 1 }).expect(200)).body;
    expect(changed.safety.state).toBe('MATCHED');
    // deleting the check-in removes its notice
    await http().delete(`/health/check-ins/${low.id}`).set(recent.auth).expect(200);
    expect(await prisma.safetyNotice.count({ where: { recordId: low.id } })).toBe(0);
    const late = await account();
    await gave(late, 200);
    expect((await checkIn(late, 1).expect(201)).body.safety.matches).toEqual([]);
    expect((await symptom(late, 'Fever', 'FEVER').expect(201)).body.safety.matches).toEqual([]);
    const never = await account();
    expect((await checkIn(never, 1).expect(201)).body.safety.matches).toEqual([]);
  });

  it('applies a postpartum safety rule only within its days after her recorded birth', async () => {
    vi.spyOn(app.get(RuleRegistryService), 'approvedSafetyRules').mockResolvedValue(postpartumRules as never);
    const recent = await account();
    await gave(recent, 10);
    const hit = (await http().post('/health/bleeding-days').set(recent.auth).send({ day: ago(0), intensity: 'HEAVY' }).expect(201)).body;
    expect(hit.safety).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW', matches: [{ ruleKey: 'pp-bleeding', guidanceContentKey: 'safety-postpartum-bleeding' }] });
    const light = (await http().post('/health/bleeding-days').set(recent.auth).send({ day: ago(1), intensity: 'LIGHT' }).expect(201)).body;
    expect(light.safety.state).not.toBe('MATCHED');
    const late = await account();
    await gave(late, 200);
    expect((await http().post('/health/bleeding-days').set(late.auth).send({ day: ago(0), intensity: 'HEAVY' }).expect(201)).body.safety).toMatchObject({ state: 'NOT_ASSESSED', level: null, matches: [] });
    const never = await account();
    expect((await http().post('/health/bleeding-days').set(never.auth).send({ day: ago(0), intensity: 'HEAVY' }).expect(201)).body.safety).toMatchObject({ state: 'NOT_ASSESSED', matches: [] });
    const loss = await account();
    await gave(loss, 10, 'MISCARRIAGE');
    expect((await http().post('/health/bleeding-days').set(loss.auth).send({ day: ago(0), intensity: 'HEAVY' }).expect(201)).body.safety.matches).toEqual([]);
  });
});
