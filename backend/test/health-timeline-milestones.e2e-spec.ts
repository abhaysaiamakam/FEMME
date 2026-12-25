import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.5 stage B: milestones, contraception and allergies on the timeline (IDN-101, TML-001). Synthetic data only. */
interface Item {
  id: string;
  type: string;
  title: string;
  summary: string | null;
  datePrecision: string;
  dateBasis: string;
  date: { value: string | null; precision: string } | null;
  provenance: { sourceId: string };
  history: { recordType: string; recordId: string } | null;
}

describe('timeline milestones, contraception and allergies (e2e, M2.5)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];

  const woman = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const headers = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
    const server = () => request(app.getHttpServer());
    const get = (path: string) => server().get(path).set(headers);
    const post = async (path: string, body: object) => {
      const response = await server().post(path).set(headers).send(body);
      expect(response.status, `${JSON.stringify(body)} ${JSON.stringify(response.body)}`).toBe(201);
      return response.body;
    };
    const put = async (path: string, body: object) => {
      const response = await server().put(path).set(headers).send(body);
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body;
    };
    const all = async (query = '') => {
      const dated: Item[] = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: Item[]; pageInfo: { nextCursor: string | null } } } = await get(`/health/timeline?limit=2${query}${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
        dated.push(...page.body.data);
        cursor = page.body.pageInfo.nextCursor;
      } while (cursor);
      const undated = (await get(`/health/timeline/undated?limit=100${query}`).expect(200)).body.data as Item[];
      return { dated, undated };
    };
    return { get, post, put, all };
  };

  const month = (value: string) => ({ value, precision: 'MONTH' });
  const day = (value: string) => ({ value, precision: 'DAY' });
  const unknown = { value: null, precision: 'UNKNOWN' };
  const view = (items: Item[]) => items.map((item) => [item.type, item.title, item.summary, item.date?.value ?? null, item.datePrecision]);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  it('shows her first period and each pregnancy as milestones, never how a pregnancy went', async () => {
    const her = await woman();
    await her.put('/health/profile/me/reproductive-history', { menarcheOn: month('2005-04') });
    await her.post('/health/profile/me/pregnancies', { status: 'ENDED', startedOn: month('2019-03'), endedOn: day('2019-06-14'), outcome: 'MISCARRIAGE', gestationWeeksAtEnd: 11, plurality: 2 });
    await her.post('/health/profile/me/pregnancies', { status: 'ONGOING', startedOn: day('2026-01-10') });
    await her.post('/health/profile/me/pregnancies', { status: 'ENDED', outcome: 'OTHER', outcomeDetail: 'ZEBRAWORD' });

    const { dated, undated } = await her.all('&domains=milestones');
    expect(view(dated)).toEqual([
      ['MILESTONE', 'Pregnancy started', null, '2026-01-10', 'DAY'],
      ['MILESTONE_ENDED', 'Pregnancy ended', null, '2019-06-14', 'DAY'],
      ['MILESTONE', 'Pregnancy started', null, '2019-03', 'MONTH'],
      ['MILESTONE', 'First period', null, '2005-04', 'MONTH'],
    ]);
    // a pregnancy with no dates is listed apart, start and end; an ongoing one has no end
    expect(undated.map((item) => item.title).sort((a, b) => a.localeCompare(b))).toEqual(['Pregnancy ended', 'Pregnancy started']);
    expect(JSON.stringify([...dated, ...undated])).not.toMatch(/MISCARRIAGE|miscarriage|ZEBRAWORD|outcome|plurality|"11/i);
  });

  it('places a first period known only by age among the undated, and shows none when nothing was recorded', async () => {
    const her = await woman();
    expect(await her.all('&domains=milestones')).toEqual({ dated: [], undated: [] });
    await her.put('/health/profile/me/reproductive-history', { menarcheAgeYears: 13 });
    const { dated, undated } = await her.all('&domains=milestones');
    expect([dated, view(undated)]).toEqual([[], [['MILESTONE', 'First period', 'at age 13', null, 'UNKNOWN']]]);
  });

  it('shows no first period when her reproductive history exists but holds nothing about it', async () => {
    const her = await woman();
    await her.put('/health/profile/me/reproductive-history', { menarcheAgeYears: 12 });
    await her.put('/health/profile/me/reproductive-history', { menarcheAgeYears: null });
    expect(await her.all('&domains=milestones')).toEqual({ dated: [], undated: [] });
  });

  it('shows contraception from start to end, a current one without an end', async () => {
    const her = await woman();
    await her.post('/health/profile/me/contraception', { method: 'IMPLANT', startedOn: month('2020-01'), isCurrent: false, endedOn: month('2022-01') });
    await her.post('/health/profile/me/contraception', { method: 'CONDOM', startedOn: unknown, isCurrent: true });
    await her.post('/health/profile/me/contraception', { method: 'PATCH', startedOn: month('2023-01'), isCurrent: false, endedOn: unknown });

    const { dated, undated } = await her.all('&types=CONTRACEPTION,CONTRACEPTION_ENDED');
    expect(view(dated)).toEqual([
      ['CONTRACEPTION', 'Contraception started', 'PATCH', '2023-01', 'MONTH'],
      ['CONTRACEPTION_ENDED', 'Contraception ended', 'IMPLANT', '2022-01', 'MONTH'],
      ['CONTRACEPTION', 'Contraception started', 'IMPLANT', '2020-01', 'MONTH'],
    ]);
    expect(view(undated).map((row) => [row[0], row[2]]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([['CONTRACEPTION', 'CONDOM'], ['CONTRACEPTION_ENDED', 'PATCH']]);
  });

  it('shows an allergy by its onset, else when recorded, and says when it was refuted', async () => {
    const her = await woman();
    await her.post('/health/profile/me/allergies', { substance: 'Peanut', category: 'FOOD', assertion: 'REACTION_REPORTED', severity: 'SEVERE', reaction: 'ZEBRAWORD', onsetOn: month('2010-05') });
    const penicillin = await her.post('/health/profile/me/allergies', { substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED' });
    await her.post(`/health/profile/me/allergies/${penicillin.id}/assessment`, { assessment: 'REFUTED', assessedOn: day('2024-03-10') });

    const { dated, undated } = await her.all('&domains=allergies');
    expect(undated).toEqual([]);
    expect(dated.map((item) => [item.title, item.summary, item.dateBasis])).toEqual([
      ['Allergy record: Penicillin', 'SUSPECTED · REFUTED', 'RECORDED_AT'],
      ['Allergy record: Peanut', 'REACTION_REPORTED · SEVERE · ACTIVE', 'STARTED_AT'],
    ]);
    expect(JSON.stringify(dated)).not.toContain('ZEBRAWORD');
  });

  it('gives each new item its history, and shows another woman nothing', async () => {
    const her = await woman();
    await her.put('/health/profile/me/reproductive-history', { menarcheOn: month('2005-04') });
    await her.post('/health/profile/me/pregnancies', { status: 'ENDED', startedOn: month('2019-03'), endedOn: month('2019-11') });
    await her.post('/health/profile/me/contraception', { method: 'IMPLANT', startedOn: month('2020-01'), isCurrent: true });
    await her.post('/health/profile/me/allergies', { substance: 'Latex', category: 'LATEX', assertion: 'SUSPECTED' });

    const mine = await her.all('&domains=milestones,allergies,reproductive');
    expect(mine.dated).toHaveLength(5);
    for (const item of mine.dated) await her.get(`/health/records/${item.history!.recordType}/${item.history!.recordId}/revisions`).expect(200);

    const stranger = await woman();
    expect(await stranger.all('&domains=milestones,allergies,reproductive')).toEqual({ dated: [], undated: [] });
  });
});
