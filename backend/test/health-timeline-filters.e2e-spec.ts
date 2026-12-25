import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { TIMELINE_DOMAINS, TimelineEventType } from '../src/modules/health-timeline/timeline.types.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.5 stage A: condition, symptom and domain filters, and the history address. Synthetic data only. */
interface Item {
  id: string;
  type: string;
  provenance: { sourceId: string };
  history: { recordType: string; recordId: string } | null;
}

describe('timeline filters (e2e, M2.5)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const woman = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const headers = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
    const get = (path: string) => request(app.getHttpServer()).get(path).set(headers);
    const post = async (path: string, body: object) => (await request(app.getHttpServer()).post(path).set(headers).send(body).expect(201)).body;
    /** Every page of a timeline query, dated then undated. */
    const all = async (query = '', limit = 3) => {
      const items: Item[] = [];
      for (const path of ['/health/timeline', '/health/timeline/undated']) {
        let cursor: string | null = null;
        do {
          const page: { body: { data: Item[]; pageInfo: { nextCursor: string | null } } } = await get(`${path}?limit=${limit}${query}${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
          items.push(...page.body.data);
          cursor = page.body.pageInfo.nextCursor;
        } while (cursor);
      }
      return items;
    };
    return { id: account.userId, get, post, all, headers };
  };
  type Woman = Awaited<ReturnType<typeof woman>>;
  const sources = (items: Item[]) => items.map((item) => `${item.type}:${item.provenance.sourceId}`).sort();

  const history = async (her: Woman) => {
    const day = (value: string) => ({ value, precision: 'DAY' });
    const condition = await her.post('/health/conditions', { name: 'Migraine' });
    const other = await her.post('/health/conditions', { name: 'Asthma' });
    const event = await her.post('/health/events', { type: 'APPOINTMENT', title: 'Neurology visit', occurredOn: day('2026-02-01'), conditionId: condition.id });
    const cramps = await her.post('/health/symptoms', { name: 'Cramps', startedOn: day('2026-02-02'), endedOn: day('2026-02-03'), conditionId: condition.id });
    const crampsAgain = await her.post('/health/symptoms', { name: 'period cramps', startedOn: { value: null, precision: 'UNKNOWN' } });
    const own = await her.post('/health/symptoms', { name: 'Buzzing  Ears', startedOn: day('2026-02-04') });
    const ownAgain = await her.post('/health/symptoms', { name: ' buzzing ears ', startedOn: day('2026-02-05') });
    const medication = await her.post('/health/medications', { name: 'Tablet', startedOn: day('2026-02-06'), conditionId: condition.id });
    const sleep = await her.post('/health/sleep', { startedOn: day('2026-02-07'), quality: 'GOOD' });
    const cycle = await her.post('/health/cycles', { periodStart: '2026-02-08' });
    return { condition, other, event, cramps, crampsAgain, own, ownAgain, medication, sleep, cycle };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('puts every event type in exactly one domain', () => {
    const grouped = Object.values(TIMELINE_DOMAINS).flat();
    expect([...grouped].sort()).toEqual(Object.values(TimelineEventType).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it('filters by a condition: the condition and what is linked to it, each once, and nothing for another account', async () => {
    const her = await woman();
    const h = await history(her);
    const linked = await her.all(`&conditionId=${h.condition.id}`);
    expect(sources(linked)).toEqual(
      [
        `CONDITION:${h.condition.id}`,
        `HEALTH_EVENT:${h.event.id}`,
        `SYMPTOM:${h.cramps.id}`,
        `SYMPTOM_ENDED:${h.cramps.id}`,
        `MEDICATION:${h.medication.id}`,
      ].sort(),
    );
    expect(sources(await her.all(`&conditionId=${h.other.id}`))).toEqual([`CONDITION:${h.other.id}`]);

    const stranger = await woman();
    await history(stranger);
    expect(await stranger.all(`&conditionId=${h.condition.id}`)).toEqual([]);
    expect(await her.all('&conditionId=nope')).toEqual([]);
  });

  it('filters by a symptom code, dated and undated, and by "the same as this entry"', async () => {
    const her = await woman();
    const h = await history(her);
    const cramps = [`SYMPTOM:${h.cramps.id}`, `SYMPTOM:${h.crampsAgain.id}`, `SYMPTOM_ENDED:${h.cramps.id}`].sort();
    expect(sources(await her.all('&symptomCode=CRAMPS'))).toEqual(cramps);
    expect(sources(await her.all(`&symptomId=${h.crampsAgain.id}`))).toEqual(cramps);
    // no term: the same words, whatever the case and spacing
    expect(sources(await her.all(`&symptomId=${h.own.id}`))).toEqual([`SYMPTOM:${h.own.id}`, `SYMPTOM:${h.ownAgain.id}`].sort());
    expect(await her.all('&symptomCode=HEADACHE')).toEqual([]);

    const stranger = await woman();
    await history(stranger);
    expect(await stranger.all(`&symptomId=${h.cramps.id}`)).toEqual([]);
    expect((await stranger.all('&symptomCode=CRAMPS')).every((item) => item.provenance.sourceId !== h.cramps.id)).toBe(true);
  });

  it('filters by domain, combined with types and dates, and keeps estimates opt-in', async () => {
    const her = await woman();
    const h = await history(her);
    expect(sources(await her.all('&domains=lifestyle'))).toEqual([`SLEEP:${h.sleep.id}`]);
    expect(sources(await her.all('&domains=lifestyle,reproductive'))).toEqual([`CYCLE_RECORD:${h.cycle.id}`, `SLEEP:${h.sleep.id}`].sort());
    expect(sources(await her.all('&domains=symptoms&types=SYMPTOM_ENDED'))).toEqual([`SYMPTOM_ENDED:${h.cramps.id}`]);
    expect(await her.all('&domains=lifestyle&types=SYMPTOM')).toEqual([]);
    const dated = (await her.get(`/health/timeline?domains=symptoms&conditionId=${h.condition.id}&from=2026-02-03T12:00:00Z`).expect(200)).body;
    expect(sources(dated.data)).toEqual([`SYMPTOM_ENDED:${h.cramps.id}`]);
    expect(dated.appliedFilters).toMatchObject({ domains: ['symptoms'], conditionId: h.condition.id, symptomCode: null, symptomId: null });
  });

  it('refuses a malformed filter, and a cursor used with other filters', async () => {
    const her = await woman();
    const h = await history(her);
    for (const query of ['domains=everything', 'domains=lifestyle,lifestyle', 'symptomCode=cramps', 'symptomCode=NOT_A_TERM', `symptomCode=CRAMPS&symptomId=${h.cramps.id}`, 'symptomName=Cramps', `conditionId=${'x'.repeat(65)}`, 'conditionId=%00']) {
      for (const path of ['/health/timeline', '/health/timeline/undated']) expect((await her.get(`${path}?${query}`)).status, `${path} ${query}`).toBe(400);
    }
    const cursor = (await her.get(`/health/timeline?limit=1&conditionId=${h.condition.id}`).expect(200)).body.pageInfo.nextCursor as string;
    await her.get(`/health/timeline?limit=1&conditionId=${h.condition.id}&cursor=${cursor}`).expect(200);
    for (const other of ['', `&conditionId=${h.other.id}`, '&domains=symptoms', `&conditionId=${h.condition.id}&symptomCode=CRAMPS`]) {
      await her.get(`/health/timeline?limit=1${other}&cursor=${cursor}`).expect(400);
    }
  });

  it('binds a cursor to each of the newer filters, on the dated and the undated list', async () => {
    const her = await woman();
    const h = await history(her);
    const unknown = { value: null, precision: 'UNKNOWN' };
    for (const name of ['Cramps', 'cramps', 'period cramps']) await her.post('/health/symptoms', { name, startedOn: unknown, conditionId: h.condition.id });
    const filters = [`conditionId=${h.condition.id}`, 'symptomCode=CRAMPS', `symptomId=${h.cramps.id}`, 'domains=symptoms'];
    for (const path of ['/health/timeline', '/health/timeline/undated']) {
      for (const mine of filters) {
        const cursor = (await her.get(`${path}?limit=1&${mine}`).expect(200)).body.pageInfo.nextCursor as string;
        expect(cursor, `${path} ${mine}`).toBeTruthy();
        await her.get(`${path}?limit=1&${mine}&cursor=${cursor}`).expect(200);
        // dropping the filter, or adding one more, is another question
        await her.get(`${path}?limit=1&cursor=${cursor}`).expect(400);
        const extra = mine.startsWith('domains') ? `conditionId=${h.condition.id}` : 'domains=symptoms';
        await her.get(`${path}?limit=1&${mine}&${extra}&cursor=${cursor}`).expect(400);
      }
    }
  });

  it('gives every correctable item the address of its history, and only those', async () => {
    const her = await woman();
    const h = await history(her);
    await request(app.getHttpServer()).patch(`/health/sleep/${h.sleep.id}`).set(her.headers).send({ quality: 'POOR' }).expect(200);
    const items = await her.all();
    for (const item of items) {
      expect(item.history, item.id).toMatchObject({ recordId: item.provenance.sourceId });
      await her.get(`/health/records/${item.history!.recordType}/${item.history!.recordId}/revisions`).expect(200);
    }
    // a document cannot be corrected in place: no address
    await prisma.medicalDocument.create({ data: { userId: her.id, type: 'OTHER', status: 'UPLOADED', originalFilename: 'a.pdf', mimeType: 'application/pdf', fileSize: 1, storageKey: `e2e/m25/${h.condition.id}`, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } });
    const documents = await her.all('&domains=documents');
    expect(documents.map((item) => item.history)).toEqual([null]);
    expect(JSON.stringify(items)).not.toContain('"snapshot"');
  });
});
