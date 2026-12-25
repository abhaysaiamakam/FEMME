import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M10.3 through the API, with the module in preview. All data is synthetic. */
describe('migraine module (e2e, M10.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const before = process.env.FEMME_CONDITION_MODULES;

  type Her = { userId: string; auth: Record<string, string> };
  const http = () => request(app.getHttpServer());
  const account = async (on = true): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    if (on) await http().put('/health/profile/me/modules/migraine').set(her.auth).send({ enabled: true }).expect(200);
    return her;
  };
  const ok = async (her: Her, method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object, status = method === 'post' ? 201 : 200) => {
    const response = await http()[method](path).set(her.auth).send(body);
    expect(response.status, `${method} ${path}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body;
  };
  const at = (day: string) => `${day}T08:00:00.000Z`;
  const log = (her: Her, over: object = {}, status?: number) =>
    ok(her, 'post', '/health/modules/migraine/episodes', { name: 'Headache', severity: 'SEVERE', painScore: 7, startedAt: at('2026-03-10'), ...over }, status);
  const dose = async (her: Her) => {
    const medication = await ok(her, 'post', '/health/medications', { name: `Synthetic medicine ${randomUUID().slice(0, 8)}`, status: 'ACTIVE' });
    return (await ok(her, 'post', `/health/medications/${medication.id}/doses`, { status: 'TAKEN', takenAt: at('2026-03-10') })).id as string;
  };
  const months = async (her: Her) => (await ok(her, 'get', '/health/modules/migraine/summary')).summary;

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    if (before === undefined) delete process.env.FEMME_CONDITION_MODULES;
    else process.env.FEMME_CONDITION_MODULES = before;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('logs a headache and its episode in one step, checked for safety like any headache', async () => {
    const her = await account();
    const logged = await log(her, { details: { nausea: true, lightSensitivity: false, headAreas: ['LEFT_SIDE', 'TEMPLE'], triggers: ['STRESS'], triggerNote: '  synthetic note  ', weather: ['HUMID'] } });
    expect(logged).toMatchObject({ termCode: 'HEADACHE', severity: 'SEVERE', safety: { state: 'NOT_ASSESSED' } });
    expect(logged.migraineEpisode).toMatchObject({ nausea: true, lightSensitivity: false, soundSensitivity: null, triggerNote: 'synthetic note', headAreas: ['LEFT_SIDE', 'TEMPLE'], medicines: [], provenance: { source: 'USER_ENTERED' } });
    expect(logged.migraineEpisode.headache.id).toBe(logged.id);
    const timeline = await ok(her, 'get', '/health/timeline?types=SYMPTOM');
    expect(timeline.data[0].summary).toContain('migraine episode');
    // She marked it: no condition record is created from it.
    expect(await prisma.medicalCondition.count({ where: { userId: her.userId } })).toBe(0);
  });

  it('a repeated log creates one headache and one episode', async () => {
    const her = await account();
    const key = randomUUID();
    const send = () => http().post('/health/modules/migraine/episodes').set(her.auth).set('Idempotency-Key', key).send({ name: 'Headache', startedAt: at('2026-03-10') });
    const first = (await send().expect(201)).body;
    const again = (await send().expect(201)).body;
    expect(again.migraineEpisode.id).toBe(first.migraineEpisode.id);
    expect([await prisma.symptomEntry.count({ where: { userId: her.userId } }), await prisma.migraineEpisode.count({ where: { userId: her.userId } })]).toEqual([1, 1]);
  });

  it('marks only her own headache, and unmarking leaves the headache', async () => {
    const her = await account();
    const other = await account();
    const plain = await ok(her, 'post', '/health/symptoms', { name: 'Headache', startedAt: at('2026-03-10') });
    const cramps = await ok(her, 'post', '/health/symptoms', { name: 'Cramps', startedAt: at('2026-03-10') });
    await ok(her, 'post', `/health/modules/migraine/headaches/${cramps.id}/episode`, {}, 400);
    await ok(other, 'post', `/health/modules/migraine/headaches/${plain.id}/episode`, {}, 404);
    const episode = await ok(her, 'post', `/health/modules/migraine/headaches/${plain.id}/episode`, { details: { nausea: false } });
    await ok(her, 'post', `/health/modules/migraine/headaches/${plain.id}/episode`, {}, 409);
    for (const method of ['get', 'patch', 'delete'] as const) {
      await ok(other, method, `/health/modules/migraine/episodes/${episode.id}`, method === 'patch' ? { details: { nausea: true } } : undefined, 404);
    }
    expect((await ok(other, 'get', '/health/modules/migraine/episodes')).data).toEqual([]);
    await ok(her, 'delete', `/health/modules/migraine/episodes/${episode.id}`);
    expect(await prisma.symptomEntry.count({ where: { id: plain.id } })).toBe(1);
  });

  it('keeps the history of a change, and only the owner may read it', async () => {
    const her = await account();
    const id = (await log(her, { details: { nausea: true, triggers: ['STRESS'] } })).migraineEpisode.id;
    const changed = await ok(her, 'patch', `/health/modules/migraine/episodes/${id}`, { details: { nausea: null, triggers: [] }, expectedRevision: 1 });
    expect(changed).toMatchObject({ revision: 2, edited: true, nausea: null, triggers: [] });
    await ok(her, 'patch', `/health/modules/migraine/episodes/${id}`, { details: { nausea: true }, expectedRevision: 1 }, 409);
    const history = await ok(her, 'get', `/health/records/migraine-episodes/${id}/revisions`);
    expect(JSON.stringify(history)).toContain('STRESS');
    const other = await account();
    expect((await http().get(`/health/records/migraine-episodes/${id}/revisions`).set(other.auth)).status).toBeGreaterThanOrEqual(403);
  });

  it('refuses what it cannot take, and writes nothing', async () => {
    const her = await account();
    const counts = () => Promise.all([prisma.symptomEntry.count({ where: { userId: her.userId } }), prisma.migraineEpisode.count({ where: { userId: her.userId } })]);
    for (const over of [
      { termCode: 'CRAMPS' }, { details: { headAreas: ['ELBOW'] } }, { details: { triggers: ['STRESS', 'STRESS'] } }, { details: { nausea: 'yes' } },
      { details: { headAreas: null } }, { details: { triggerNote: 'x'.repeat(501) } }, { details: { weather: ['FOG'] } }, { details: { extra: 1 } },
      { details: 'nausea' }, { userId: her.userId }, { startedAt: undefined },
    ]) {
      await log(her, over, 400);
    }
    expect(await counts()).toEqual([0, 0]);
    const id = (await log(her)).migraineEpisode.id;
    for (const body of [{}, { details: {} }, { details: { nausea: true }, extra: 1 }]) await ok(her, 'patch', `/health/modules/migraine/episodes/${id}`, body, 400);
  });

  it('links a dose she took, once, with her answer and no verdict', async () => {
    const her = await account();
    const other = await account();
    const id = (await log(her)).migraineEpisode.id;
    const taken = await dose(her);
    const medicationId = (await prisma.medicationDoseLog.findUniqueOrThrow({ where: { id: taken } })).medicationId;
    const skipped = await prisma.medicationDoseLog.create({ data: { userId: her.userId, medicationId, status: 'SKIPPED', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    await ok(her, 'post', `/health/modules/migraine/episodes/${id}/medicines`, { doseLogId: skipped.id }, 400);
    await ok(her, 'post', `/health/modules/migraine/episodes/${id}/medicines`, { doseLogId: await dose(other) }, 404);
    await ok(other, 'post', `/health/modules/migraine/episodes/${id}/medicines`, { doseLogId: await dose(other) }, 404);
    const link = await ok(her, 'post', `/health/modules/migraine/episodes/${id}/medicines`, { doseLogId: taken });
    expect(link).toMatchObject({ doseLogId: taken, response: null });
    await ok(her, 'post', `/health/modules/migraine/episodes/${id}/medicines`, { doseLogId: taken }, 409);
    expect(await ok(her, 'patch', `/health/modules/migraine/medicines/${link.id}`, { response: 'HELPED_A_LITTLE', expectedRevision: 1 })).toMatchObject({ response: 'HELPED_A_LITTLE', revision: 2 });
    await ok(her, 'patch', `/health/modules/migraine/medicines/${link.id}`, { response: 'CURED' }, 400);
    await ok(other, 'patch', `/health/modules/migraine/medicines/${link.id}`, { response: 'HELPED' }, 404);
    await ok(other, 'delete', `/health/modules/migraine/medicines/${link.id}`, undefined, 404);
    const page = await ok(her, 'get', '/health/modules/migraine?section=symptoms');
    expect(page.data[0].migraineEpisode.medicines).toEqual([{ doseLogId: taken, response: 'HELPED_A_LITTLE' }]);
    await ok(her, 'delete', `/health/modules/migraine/medicines/${link.id}`);
    expect(await prisma.medicationDoseLog.count({ where: { id: taken } })).toBe(1);
  });

  it('summarises her marked headaches by month, and recalculates when a record changes', async () => {
    const her = await account();
    expect(await months(her)).toMatchObject({ outcome: 'INSUFFICIENT_DATA' });
    const first = await log(her);
    await log(her, { startedAt: at('2026-03-10'), painScore: 3, severity: 'MILD' });
    await log(her, { startedAt: undefined, startedOn: { value: '2026-04', precision: 'MONTH' }, painScore: undefined, severity: undefined });
    await ok(her, 'post', '/health/symptoms', { name: 'Headache', startedAt: at('2026-03-20'), painScore: 9 });
    const summary = await months(her);
    expect(summary).toMatchObject({ outcome: 'RESULT', contentClass: 'ANALYTICAL_OBSERVATION' });
    expect((await ok(her, 'get', '/health/modules/migraine/summary')).reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
    expect(summary.result.months).toEqual([
      { month: '2026-03', episodes: 2, daysWithAnEpisode: 1, pain: { lowest: 3, median: 5, highest: 7, notRecorded: 0 }, severity: { MILD: 1, SEVERE: 1 } },
      { month: '2026-04', episodes: 1, daysWithAnEpisode: 0, pain: { lowest: null, median: null, highest: null, notRecorded: 1 }, severity: { NOT_RECORDED: 1 } },
    ]);
    await ok(her, 'patch', `/health/symptoms/${first.id}`, { painScore: 1, expectedRevision: first.revision });
    expect((await months(her)).result.months[0].pain).toEqual({ lowest: 1, median: 2, highest: 3, notRecorded: 0 });
    await ok(her, 'delete', `/health/modules/migraine/episodes/${first.migraineEpisode.id}`);
    expect((await months(her)).result.months[0].episodes).toBe(1);
    // The numbers carry no direction, cause or trigger.
    expect(JSON.stringify((await months(her)).result)).not.toMatch(/improv|worse|increas|decreas|caus|trigger|more|less/i);
  });

  it('shows the episode on her page and report, and the list newest first', async () => {
    const her = await account();
    await log(her, { startedAt: at('2026-02-01'), details: { triggers: ['CAFFEINE'] } });
    await log(her, { startedAt: at('2026-03-01') });
    const list = await ok(her, 'get', '/health/modules/migraine/episodes?limit=1');
    expect(list.data[0].headache.startedAt).toBe(at('2026-03-01'));
    const next = await ok(her, 'get', `/health/modules/migraine/episodes?limit=1&after=${list.nextAfter}`);
    expect(next.data[0].headache.startedAt).toBe(at('2026-02-01'));
    expect(next.nextAfter).toBeNull();
    const report = await ok(her, 'get', '/health/modules/migraine/report');
    const symptoms = report.sections.find((section: { section: string }) => section.section === 'symptoms');
    expect(symptoms.items[1].migraineEpisode.possibleTriggers).toEqual(['CAFFEINE']);
    expect(report.reviewStatus).toBe('NOT_CLINICALLY_REVIEWED');
  });

  it('every migraine route is closed to someone who has not switched it on, and to no one signed in', async () => {
    const her = await account();
    const id = (await log(her)).migraineEpisode.id;
    await http().put('/health/profile/me/modules/migraine').set(her.auth).send({ enabled: false }).expect(200);
    await log(her, {}, 404);
    await ok(her, 'get', '/health/modules/migraine/episodes', undefined, 404);
    await ok(her, 'get', `/health/modules/migraine/episodes/${id}`, undefined, 404);
    await ok(her, 'get', '/health/modules/migraine/summary', undefined, 404);
    await ok(her, 'delete', `/health/modules/migraine/episodes/${id}`, undefined, 404);
    expect(await prisma.migraineEpisode.count({ where: { userId: her.userId } })).toBe(1);
    await http().get('/health/modules/migraine/episodes').expect(401);
    await http().post('/health/modules/migraine/episodes').send({}).expect(401);
  });

  it('without preview nothing of the module exists, and her records stay', async () => {
    const her = await account();
    const id = (await log(her)).migraineEpisode.id;
    // Last: the same database, served by one application without preview.
    await app.close();
    delete process.env.FEMME_CONDITION_MODULES;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await log(her, {}, 404);
    await ok(her, 'get', '/health/modules/migraine/summary', undefined, 404);
    await ok(her, 'get', `/health/modules/migraine/episodes/${id}`, undefined, 404);
    await ok(her, 'delete', `/health/modules/migraine/episodes/${id}`, undefined, 404);
    expect(await prisma.migraineEpisode.count({ where: { userId: her.userId } })).toBe(1);
  }, 120_000);
});
