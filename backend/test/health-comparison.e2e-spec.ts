import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { FindingsApiService } from '../src/modules/findings/findings-api.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M11.4 stage D, against C1, C2, M1, R1, P1 and X1. Synthetic data only. */
describe('Her values over a period and side by side (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => {
      const response = await http().post(path).set(auth).send(body);
      if (response.status !== 201) throw new Error(`${path} ${response.status} ${JSON.stringify(response.body.message)}`);
      return response;
    };
    const series = async (query: Record<string, string>) => (await http().get('/health/analytics/series').query(query).set(auth).expect(200)).body;
    const compare = async (query: Record<string, string>) => (await http().get('/health/analytics/comparison').query(query).set(auth).expect(200)).body;
    return { id: created.userId, auth, post, series, compare };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const values = (side: { items: Array<{ day: string; value: number | null }> }) => side.items.map((item) => [item.day, item.value]);
  const headache = (her: Her, startedOn: object, endedOn?: object) => her.post('/health/symptoms', { name: 'Headache', startedOn, ...(endedOn ? { endedOn } : {}) });
  const on = (value: string) => ({ value, precision: 'DAY' });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('measures cycles from recorded start to recorded start, and says what is not known (C1, M1)', async () => {
    const her = await account();
    await her.post('/health/cycles', { periodStart: '2025-12-04', periodEnd: '2025-12-08' });
    await her.post('/health/cycles', { periodStart: '2026-01-01', periodEnd: '2026-01-05' });
    await her.post('/health/cycles', { periodStart: '2026-01-31' });
    const aside = await prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date('2026-01-03'), ...patient } });
    const kept = await prisma.cycleRecord.findFirstOrThrow({ where: { userId: her.id, periodStart: new Date('2026-01-01') } });
    await her.post('/health/duplicates/decisions', { type: 'PERIOD', recordIds: [kept.id, aside.id], choice: 'SAME_THING', keptId: kept.id });

    const answer = await her.compare({ metric: 'cycle-length', firstFrom: '2025-12-01', firstTo: '2025-12-31', secondFrom: '2026-01-01', secondTo: '2026-01-31' });
    expect(answer.definition).toMatchObject({ metric: 'cycle-length', version: 1, unit: 'days' });
    expect(values(answer.first)).toEqual([['2025-12-04', 28]]);
    expect(values(answer.second)).toEqual([['2026-01-01', 30], ['2026-01-31', null]]);
    expect(answer.second.items[1]).toMatchObject({ incomplete: true, notKnownBecause: 'NEXT_PERIOD_NOT_RECORDED' });
    expect(answer.second).toMatchObject({ days: 31, count: 1, lowest: 30, highest: 30, leftOut: [{ recordId: aside.id, reason: 'SET_ASIDE_AS_DUPLICATE' }] });

    const periods = await her.series({ metric: 'period-length', from: '2026-01-01', to: '2026-01-31' });
    expect(values(periods)).toEqual([['2026-01-01', 5], ['2026-01-31', null]]);
    expect(periods.items[1].notKnownBecause).toBe('END_NOT_RECORDED');

    const empty = await her.series({ metric: 'cycle-length', from: '2024-01-01', to: '2024-12-31' });
    expect(empty).toMatchObject({ state: 'NOTHING_RECORDED', count: null, lowest: null, highest: null, items: [] });
  }, 60_000);

  it('counts distinct days across months, years and a leap day, by the day in the captured zone (C2)', async () => {
    const her = await account();
    await headache(her, on('2027-12-31'), on('2028-01-01'));
    await headache(her, on('2028-02-28'), on('2028-03-01'));
    await headache(her, on('2028-02-29'));
    // 20:00 in UTC on the last day of April is already the first of May in Kolkata
    await headache(her, { value: '2028-05-01T01:30:00+05:30', precision: 'DATETIME', timeZone: 'Asia/Kolkata' });
    await headache(her, { value: '2028-05-31T19:00:00-07:00', precision: 'DATETIME', timeZone: 'America/Los_Angeles' });
    await headache(her, { value: '2028-07', precision: 'MONTH' });
    const all = await her.series({ metric: 'symptom-days', symptom: 'headache', from: '2027-12-01', to: '2028-07-31' });
    expect(all.items.map((item: { day: string }) => item.day)).toEqual(['2027-12-31', '2028-01-01', '2028-02-28', '2028-02-29', '2028-03-01', '2028-05-01', '2028-05-31']);
    expect(all.items[3].recordIds).toHaveLength(2);
    expect(all.months.map((month: { month: string; value: number | null }) => [month.month, month.value])).toEqual([
      ['2027-12', 1], ['2028-01', 1], ['2028-02', 2], ['2028-03', 1], ['2028-04', null], ['2028-05', 2], ['2028-06', null], ['2028-07', null],
    ]);
    expect(all.leftOut.map((item: { reason: string }) => item.reason)).toEqual(['NOT_ONE_DAY']);
    expect(all).toMatchObject({ lowest: null, highest: null, count: 7 });
    const part = await her.series({ metric: 'symptom-days', symptom: 'headache', from: '2028-02-29', to: '2028-03-15' });
    expect(part.months.map((month: { month: string; value: number; partial: boolean }) => [month.month, month.value, month.partial])).toEqual([['2028-02', 1, true], ['2028-03', 1, true]]);
    expect(part.days).toBe(16);
  }, 60_000);

  it('marks a period that has not finished (C2)', async () => {
    const her = await account();
    const today = new Date().toISOString().slice(0, 10);
    const answer = await her.series({ metric: 'symptom-days', symptom: 'headache', from: today, to: today });
    expect(answer).toMatchObject({ incomplete: true, state: 'NOTHING_RECORDED' });
    expect(answer.months[0]).toMatchObject({ value: null, incomplete: true });
  });

  it('converts mixed units exactly, and leaves out what cannot be converted (C1)', async () => {
    const her = await account();
    const weight = (value: number, unit: string, day: string) => her.post('/health/measurements', { type: 'WEIGHT', value, unit, measuredOn: on(day) });
    await weight(60, 'kg', '2026-03-01');
    await weight(100, 'lb', '2026-03-02');
    const unread = await prisma.measurement.create({ data: { userId: her.id, type: 'WEIGHT', value: 9, unit: 'stone?', measuredOn: new Date('2026-03-03'), measuredPrecision: 'DAY', ...patient } });
    const kilograms = await her.series({ metric: 'measurement', type: 'WEIGHT', from: '2026-03-01', to: '2026-03-31' });
    expect(kilograms.definition.unit).toBe('kg');
    expect(values(kilograms)).toEqual([['2026-03-01', 60], ['2026-03-02', 45.3592]]);
    expect(kilograms).toMatchObject({ count: 2, lowest: 45.3592, highest: 60, leftOut: [{ recordId: unread.id, reason: 'UNIT_NOT_CONVERTIBLE' }] });
    const pounds = await her.series({ metric: 'measurement', type: 'WEIGHT', unit: '[lb_av]', from: '2026-03-01', to: '2026-03-31' });
    expect(values(pounds)).toEqual([['2026-03-01', 132.2774], ['2026-03-02', 100]]);
  }, 60_000);

  it('shows each sleep entry\'s duration as recorded, and none it does not have (M1)', async () => {
    const her = await account();
    await her.post('/health/sleep', { startedOn: on('2026-04-01'), durationMinutes: 420 });
    await her.post('/health/sleep', { startedOn: on('2026-04-02'), quality: 'POOR' });
    const answer = await her.series({ metric: 'sleep-duration', from: '2026-04-01', to: '2026-04-30' });
    expect(values(answer)).toEqual([['2026-04-01', 420]]);
    expect(answer.leftOut.map((item: { reason: string }) => item.reason)).toEqual(['NO_DURATION']);
    expect(answer.definition.unit).toBe('minutes');
    const other = await account();
    expect(await other.series({ metric: 'sleep-duration', from: '2026-04-01', to: '2026-04-30' })).toMatchObject({ state: 'NOTHING_RECORDED', items: [], leftOut: [] });
  });

  it('is hers alone, refuses what it cannot answer, and names no direction or cause (P1, X1, R1)', async () => {
    const her = await account();
    const other = await account();
    await headache(her, on('2026-05-01'));
    const query = { metric: 'symptom-days', symptom: 'headache', from: '2026-05-01', to: '2026-05-31' };
    expect((await her.series(query)).items).toHaveLength(1);
    const theirs = await other.series(query);
    expect(theirs).toMatchObject({ state: 'NOTHING_RECORDED', items: [], leftOut: [] });
    await http().get('/health/analytics/series').query(query).expect(401);
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: other.id, scopes: ['SYMPTOMS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    expect(await other.series(query)).toMatchObject({ items: [] });

    const bad: Array<Record<string, string>> = [
      { ...query, userId: her.id }, { ...query, from: '2026-06-01' }, { ...query, from: '2026-02-30' }, { ...query, from: '2019-01-01' }, { ...query, symptom: "' OR 1=1" }, { ...query, symptom: 'no_such_symptom' },
      { ...query, metric: 'average' }, { metric: 'cycle-length', symptom: 'headache', from: query.from, to: query.to }, { metric: 'symptom-days', from: query.from, to: query.to },
      { metric: 'measurement', from: query.from, to: query.to }, { metric: 'measurement', type: 'OTHER', from: query.from, to: query.to },
      { metric: 'measurement', type: 'WEIGHT', unit: 'mmol/L', from: query.from, to: query.to }, { metric: 'sleep-duration', unit: 'kg', from: query.from, to: query.to },
    ];
    for (const item of bad) await http().get('/health/analytics/series').query(item).set(her.auth).expect(400);
    await http().get('/health/analytics/comparison').query(query).set(her.auth).expect(400);

    const side = await her.compare({ metric: 'symptom-days', symptom: 'headache', firstFrom: '2026-04-01', firstTo: '2026-04-30', secondFrom: '2026-05-01', secondTo: '2026-05-31' });
    expect(side.first).toMatchObject({ state: 'NOTHING_RECORDED', count: null });
    expect(side.doesNotShow).toContain('NOT_A_TREND_OR_DIRECTION');
    expect(JSON.stringify({ first: side.first, second: side.second })).not.toMatch(/increas|decreas|improv|worse|worsen|cause|average|significan/i);
  }, 60_000);

  it('asks for access to the kind of record each view reads, and shows nothing when it is refused (P1)', async () => {
    const her = await account();
    const decided = vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: false, reason: 'DATA_USE_NOT_PERMITTED' as never });
    const range = { from: '2026-01-01', to: '2026-01-31' };
    const cases = [
      [{ metric: 'cycle-length' }, 'REPRODUCTIVE_HEALTH'], [{ metric: 'period-length' }, 'REPRODUCTIVE_HEALTH'], [{ metric: 'symptom-days', symptom: 'headache' }, 'SYMPTOMS'],
      [{ metric: 'sleep-duration' }, 'LIFESTYLE'], [{ metric: 'measurement', type: 'WEIGHT' }, 'MEASUREMENTS'],
    ] as const;
    for (const [choice, scope] of cases) {
      await http().get('/health/analytics/series').query({ ...choice, ...range }).set(her.auth).expect(403);
      expect(decided.mock.calls.at(-1)![1]).toMatchObject({ ownerId: her.id, actorId: her.id, requiredScope: scope, purpose: 'PERSONAL_HEALTH_MANAGEMENT', action: 'READ' });
    }
    decided.mockRestore();
  });

  it('gives a report section the nine elements of each current finding, and of nothing else (CLN-026)', async () => {
    const her = await account();
    await her.post('/health/cycles', { periodStart: '2026-01-01' });
    const compute = computingNow(app);
    await compute.compute(her.id, 'pcos-monthly', { findingType: 'pcos-monthly-summary' });
    await her.post('/health/cycles', { periodStart: '2026-01-30' });
    const current = await compute.compute(her.id, 'pcos-monthly', { findingType: 'pcos-monthly-summary' });
    const section = await app.get(FindingsApiService).evidenceSection(her.id);
    expect(section.findings).toHaveLength(1);
    expect(section.findings[0].finding.id).toBe(current.status === 'WRITTEN' ? current.findingId : '');
    for (const element of ['finding', 'supportingRecords', 'method', 'relevantDates', 'dataQuality', 'missingInformation', 'limitations', 'uncertainty', 'provenance']) {
      expect(section.findings[0]).toHaveProperty(element);
    }
    const other = await account();
    expect((await app.get(FindingsApiService).evidenceSection(other.id)).findings).toEqual([]);
  }, 60_000);
});
