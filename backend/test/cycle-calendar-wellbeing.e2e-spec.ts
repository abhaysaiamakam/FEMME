import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M7.4 stage B: symptoms, pain and check-ins in her calendar, with the cycle day. Synthetic data only. */
const SECRET = 'ZEBRAWORD';
interface Entry { labelCode: string; recordId: string; [key: string]: unknown }
interface Day { date: string; recorded: Entry[]; cycleDay: { cycleDay: number | null; reason: string | null; periodRecordId: string | null; cycleComplete: boolean | null } }

describe('cycle calendar with symptoms and check-ins (e2e, M7.4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const woman = async (zone?: string) => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const token = (await login(app, account)).accessToken;
    if (zone) await prisma.userPreferences.upsert({ where: { userId: account.userId }, update: { timeZone: zone }, create: { userId: account.userId, timeZone: zone, language: 'en' } });
    const post = async (path: string, body: object) => (await request(app.getHttpServer()).post(path).set({ Authorization: `Bearer ${token}` }).send(body).expect(201)).body;
    const calendar = async (from: string, to: string, asOf = '2026-04-15') =>
      (await request(app.getHttpServer()).get(`/health/calendar?from=${from}&to=${to}&asOf=${asOf}`).set({ Authorization: `Bearer ${token}` }).expect(200)).body as {
        days: Day[];
        truncated: { observations: boolean; symptoms: boolean; checkIns: boolean };
      };
    return { id: account.userId, token, post, calendar };
  };

  const day = (date: string) => ({ value: date, precision: 'DAY' });
  const on = (body: { days: Day[] }, date: string) => body.days.find((item) => item.date === date)!;
  const on_ = (body: { days: Day[] }, label: string) => body.days[0].recorded.filter((item) => item.labelCode === label).length;
  const ids = (body: { days: Day[] }, date: string, label: string) => on(body, date).recorded.filter((item) => item.labelCode === label).map((item) => item.recordId);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('shows a symptom recorded for a day in one request, with pain and vocabulary, and never her words', async () => {
    const her = await woman();
    const symptom = await her.post('/health/symptoms/quick', { name: 'Cramps', startedOn: day('2026-03-03'), painScore: 6, painLocations: ['LOWER_ABDOMEN'], severity: 'MODERATE', description: SECRET, impact: SECRET });
    const own = await her.post('/health/symptoms', { name: `${SECRET} in my own words`, startedOn: day('2026-03-03'), bodyLocation: SECRET });
    const body = await her.calendar('2026-03-01', '2026-03-05');

    expect(on(body, '2026-03-03').recorded.find((item) => item.recordId === symptom.id)).toEqual({
      kind: 'RECORDED', labelCode: 'RECORDED_SYMPTOM', recordId: symptom.id, dayOfEntry: 1,
      termCode: 'CRAMPS', termDisplay: 'Cramps', severity: 'MODERATE', painScore: 6, painLocations: ['LOWER_ABDOMEN'],
    });
    expect(on(body, '2026-03-03').recorded.find((item) => item.recordId === own.id)).toMatchObject({ termCode: null, termDisplay: null, painScore: null });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('places a symptom on every day of its recorded span, and only on its start day without an end day', async () => {
    const her = await woman();
    const make = async (extra: object) => (await her.post('/health/symptoms', { name: 'Fatigue', ...extra })).id as string;
    const span = await make({ startedOn: day('2026-02-27'), endedOn: day('2026-03-02') });
    const open = await make({ startedOn: day('2026-03-02') });
    const vagueEnd = await make({ startedOn: day('2026-03-02'), endedOn: { value: '2026-03', precision: 'MONTH' } });
    const longAgo = await make({ startedOn: day('2026-01-01'), endedOn: day('2026-12-01') });
    const month = await make({ startedOn: { value: '2026-03', precision: 'MONTH' } });
    const unknown = await make({ startedOn: { value: null, precision: 'UNKNOWN' } });

    const body = await her.calendar('2026-03-01', '2026-03-04');
    expect(ids(body, '2026-03-01', 'RECORDED_SYMPTOM').sort()).toEqual([span, longAgo].sort());
    expect(ids(body, '2026-03-02', 'RECORDED_SYMPTOM').sort()).toEqual([span, open, vagueEnd, longAgo].sort());
    expect(ids(body, '2026-03-03', 'RECORDED_SYMPTOM')).toEqual([longAgo]);
    expect(on(body, '2026-03-01').recorded.find((item) => item.recordId === span)).toMatchObject({ dayOfEntry: 3 });
    expect(JSON.stringify(body)).not.toContain(month);
    expect(JSON.stringify(body)).not.toContain(unknown);
  });

  it('shows check-ins and spotting on their day, and none of her other logs or the journal', async () => {
    const her = await woman();
    const when = { occurredOn: day('2026-03-02') };
    const mood = await her.post('/health/check-ins', { kind: 'MOOD', rating: 2, note: SECRET, ...when });
    const stress = await her.post('/health/check-ins', { kind: 'STRESS', stressLevel: 'HIGH', ...when });
    const spotting = await her.post('/health/reproductive-observations', { type: 'SPOTTING', observedOn: '2026-03-02', valueCode: 'LIGHT' });
    const others = [
      await her.post('/health/journal', { content: SECRET, ...when }),
      await her.post('/health/food', { mealType: 'LUNCH', description: SECRET, ...when }),
      await her.post('/health/hydration', { amount: 1, unit: 'L', ...when }),
      await her.post('/health/sleep', { startedOn: day('2026-03-02'), quality: 'GOOD' }),
      await her.post('/health/activities', { name: SECRET, startedOn: day('2026-03-02') }),
    ];

    const body = await her.calendar('2026-03-02', '2026-03-02');
    const recorded = on(body, '2026-03-02').recorded;
    expect(recorded.filter((item) => item.labelCode === 'RECORDED_CHECK_IN').sort((a, b) => String(a.checkInKind).localeCompare(String(b.checkInKind)))).toEqual([
      { kind: 'RECORDED', labelCode: 'RECORDED_CHECK_IN', recordId: mood.id, checkInKind: 'MOOD', rating: 2, stressLevel: null },
      { kind: 'RECORDED', labelCode: 'RECORDED_CHECK_IN', recordId: stress.id, checkInKind: 'STRESS', rating: null, stressLevel: 'HIGH' },
    ]);
    expect(ids(body, '2026-03-02', 'RECORDED_OBSERVATION')).toEqual([spotting.id]);
    for (const other of others) expect(JSON.stringify(body)).not.toContain(other.id);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(body.truncated).toEqual({ observations: false, symptoms: false, checkIns: false });
  });

  it('counts the cycle day from recorded starts, follows a correction, and numbers no future day', async () => {
    const her = await woman();
    const first = await her.post('/health/cycles', { periodStart: '2026-02-01', periodEnd: '2026-02-05' });
    const second = await her.post('/health/cycles', { periodStart: '2026-03-01', periodEnd: '2026-03-05' });
    const days = async (from: string, to: string, asOf?: string) => (await her.calendar(from, to, asOf)).days.map((item) => [item.date, item.cycleDay.cycleDay, item.cycleDay.reason]);

    expect(await days('2026-01-31', '2026-02-02')).toEqual([['2026-01-31', null, 'BEFORE_FIRST_RECORDED_PERIOD'], ['2026-02-01', 1, null], ['2026-02-02', 2, null]]);
    // the window does not need to contain the start it counts from
    const later = await her.calendar('2026-04-10', '2026-04-10');
    expect(later.days[0].cycleDay).toEqual({ cycleDay: 41, periodRecordId: second.id, periodStart: '2026-03-01', cycleComplete: false, reason: null });
    expect((await her.calendar('2026-02-28', '2026-02-28')).days[0].cycleDay).toMatchObject({ cycleDay: 28, periodRecordId: first.id, cycleComplete: true });
    expect(await days('2026-03-02', '2026-03-03', '2026-03-02')).toEqual([['2026-03-02', 2, null], ['2026-03-03', null, 'AFTER_TODAY']]);

    await request(app.getHttpServer()).delete(`/health/cycles/${second.id}`).set({ Authorization: `Bearer ${her.token}` }).expect(200);
    expect((await her.calendar('2026-03-02', '2026-03-02')).days[0].cycleDay).toMatchObject({ cycleDay: 30, periodRecordId: first.id, cycleComplete: false });
  });

  it('gives no day in the open cycle while a pregnancy is ongoing, and still shows what she recorded', async () => {
    const her = await woman();
    await her.post('/health/cycles', { periodStart: '2026-02-01', periodEnd: '2026-02-05' });
    await her.post('/health/cycles', { periodStart: '2026-03-01', periodEnd: '2026-03-05' });
    const mood = await her.post('/health/check-ins', { kind: 'MOOD', rating: 4, occurredOn: day('2026-03-20') });
    await prisma.pregnancy.create({ data: { userId: her.id, status: 'ONGOING', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });

    const body = await her.calendar('2026-02-10', '2026-03-20');
    expect(on(body, '2026-02-10').cycleDay).toMatchObject({ cycleDay: 10 });
    expect(on(body, '2026-03-20').cycleDay).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
    expect(ids(body, '2026-03-20', 'RECORDED_CHECK_IN')).toEqual([mood.id]);
  });

  it('does not let a period dated after today complete the current cycle (found by the stage D probe)', async () => {
    const her = await woman();
    await her.post('/health/cycles', { periodStart: '2026-03-01', periodEnd: '2026-03-05' });
    await her.post('/health/cycles', { periodStart: '2026-06-01' });
    expect((await her.calendar('2026-03-10', '2026-03-10', '2026-03-10')).days[0].cycleDay).toMatchObject({ cycleDay: 10, cycleComplete: false });
    await prisma.pregnancy.create({ data: { userId: her.id, status: 'ONGOING', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    expect((await her.calendar('2026-03-10', '2026-03-10', '2026-03-10')).days[0].cycleDay).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
  });

  it('places an exact time on its day in the zone it was captured in, else hers, including at the window edges', async () => {
    const her = await woman('Pacific/Kiritimati'); // UTC+14
    // 2026-03-01T11:00Z is 2 March in her zone and still 1 March in Los Angeles
    const preference = await her.post('/health/check-ins', { kind: 'ENERGY', rating: 3, occurredAt: '2026-03-01T11:00:00Z' });
    const captured = await her.post('/health/check-ins', { kind: 'MOOD', rating: 3, occurredOn: { value: '2026-03-01T03:00:00-08:00', precision: 'DATETIME', timeZone: 'America/Los_Angeles' } });

    expect(ids(await her.calendar('2026-03-02', '2026-03-02'), '2026-03-02', 'RECORDED_CHECK_IN')).toEqual([preference.id]);
    expect(ids(await her.calendar('2026-03-01', '2026-03-01'), '2026-03-01', 'RECORDED_CHECK_IN')).toEqual([captured.id]);
  });

  it('uses her current zone for a time recorded before she had set one', async () => {
    const her = await woman();
    const check = await her.post('/health/check-ins', { kind: 'MOOD', rating: 3, occurredAt: '2026-03-01T20:00:00Z' });
    const symptom = await her.post('/health/symptoms', { name: 'Cramps', startedAt: '2026-03-01T20:00:00Z' });
    await prisma.userPreferences.upsert({ where: { userId: her.id }, update: { timeZone: 'Asia/Kolkata' }, create: { userId: her.id, timeZone: 'Asia/Kolkata', language: 'en' } });
    const body = await her.calendar('2026-03-01', '2026-03-02');
    expect(ids(body, '2026-03-02', 'RECORDED_CHECK_IN')).toEqual([check.id]);
    expect(ids(body, '2026-03-02', 'RECORDED_SYMPTOM')).toEqual([symptom.id]);
  });

  it('keeps a symptom on its start day when the zones make its end day earlier', async () => {
    const her = await woman();
    // it starts on 2 March where she was, and ends later in time but on 1 March where she then was
    const symptom = await her.post('/health/symptoms', {
      name: 'Cramps',
      startedOn: { value: '2026-03-02T00:30:00+14:00', precision: 'DATETIME', timeZone: 'Pacific/Kiritimati' },
      endedOn: { value: '2026-03-01T00:00:00-11:00', precision: 'DATETIME', timeZone: 'Pacific/Pago_Pago' },
    });
    const body = await her.calendar('2026-03-01', '2026-03-03');
    expect(ids(body, '2026-03-02', 'RECORDED_SYMPTOM')).toEqual([symptom.id]);
    expect([...ids(body, '2026-03-01', 'RECORDED_SYMPTOM'), ...ids(body, '2026-03-03', 'RECORDED_SYMPTOM')]).toEqual([]);
  });

  it('records which kinds of her data the calendar read', async () => {
    const her = await woman();
    await her.calendar('2026-03-01', '2026-03-01');
    const events = await prisma.auditEvent.findMany({ where: { actorId: her.id, resourceType: 'CYCLE_CALENDAR' } });
    const recorded = JSON.stringify(events.map((event) => event.metadata));
    for (const scope of ['REPRODUCTIVE_HEALTH', 'SYMPTOMS', 'WELLBEING']) expect(recorded).toContain(scope);
  });

  it('shows spotting and bleeding between periods in the calendar and on the timeline (REP-012)', async () => {
    const her = await woman();
    const spotting = await her.post('/health/reproductive-observations', { type: 'SPOTTING', observedOn: '2026-03-10', valueCode: 'LIGHT' });
    const between = await her.post('/health/reproductive-observations', { type: 'INTERMENSTRUAL_BLEEDING', observedOn: '2026-03-12', valueCode: 'MODERATE' });
    const body = await her.calendar('2026-03-10', '2026-03-12');
    expect([ids(body, '2026-03-10', 'RECORDED_OBSERVATION'), ids(body, '2026-03-12', 'RECORDED_OBSERVATION')]).toEqual([[spotting.id], [between.id]]);
    const timeline = (await request(app.getHttpServer()).get('/health/timeline?types=REPRODUCTIVE_OBSERVATION').set({ Authorization: `Bearer ${her.token}` }).expect(200)).body.data;
    expect(timeline.map((item: { title: string }) => item.title)).toEqual(['Intermenstrual bleeding recorded', 'Spotting recorded']);
  });

  it('shows another woman nothing of hers', async () => {
    const her = await woman();
    await her.post('/health/cycles', { periodStart: '2026-03-01' });
    await her.post('/health/symptoms', { name: 'Cramps', startedOn: day('2026-03-02') });
    await her.post('/health/check-ins', { kind: 'MOOD', rating: 1, occurredOn: day('2026-03-02') });

    const other = await woman();
    const body = await other.calendar('2026-03-01', '2026-03-03');
    expect(body.days.flatMap((item) => item.recorded)).toEqual([]);
    expect(new Set(body.days.map((item) => item.cycleDay.reason))).toEqual(new Set(['BEFORE_FIRST_RECORDED_PERIOD']));
  });

  it('cuts and reports symptoms and observations too', async () => {
    const her = await woman();
    const provenance = WORKFLOW_PROVENANCE.patientStructuredEntry;
    const on = new Date('2026-03-02T00:00:00Z');
    await prisma.symptomEntry.createMany({ data: Array.from({ length: 5001 }, () => ({ userId: her.id, name: 'x', startedOn: on, startedPrecision: 'DAY' as const, ...provenance })) });
    await prisma.reproductiveObservation.createMany({ data: Array.from({ length: 5001 }, () => ({ userId: her.id, type: 'SPOTTING' as const, observedOn: on, valueCode: 'LIGHT' as const, ...provenance })) });

    const body = await her.calendar('2026-03-02', '2026-03-02');
    expect(body.truncated).toEqual({ observations: true, symptoms: true, checkIns: false });
    expect(on_(body, 'RECORDED_SYMPTOM')).toBe(5000);
    expect(on_(body, 'RECORDED_OBSERVATION')).toBe(5000);
  }, 120_000);

  it('says when a list was cut, and cuts it at five thousand', async () => {
    const her = await woman();
    const provenance = WORKFLOW_PROVENANCE.patientStructuredEntry;
    const occurredOn = new Date('2026-03-02T00:00:00Z');
    await prisma.wellbeingCheckIn.createMany({ data: Array.from({ length: 5001 }, () => ({ userId: her.id, kind: 'MOOD' as const, rating: 3, occurredOn, occurredPrecision: 'DAY' as const, ...provenance })) });

    const body = await her.calendar('2026-03-02', '2026-03-02');
    expect(body.truncated).toEqual({ observations: false, symptoms: false, checkIns: true });
    expect(on(body, '2026-03-02').recorded).toHaveLength(5000);
  }, 60_000);
});
