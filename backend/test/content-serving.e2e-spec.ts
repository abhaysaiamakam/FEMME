import { randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { CONTENT_SERVING_SETTING } from '../src/modules/governance/content-serving.guard.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { ALL_WORKERS, whileQuiet } from './helpers/quiet-background.js';

/**
 * M3.2 stage C (GOV-010, GOV-036; D6, D7, D10, D11; G1, G3): what a reader can get, which is nothing at all unless
 * serving is switched on. All content, sources and rules are synthetic.
 */
describe('patient content read (e2e, M3.2 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  let her: { Authorization: string };
  let herId = '';
  const saved = [process.env[CONTENT_PUBLISHING_SETTING], process.env[CONTENT_SERVING_SETTING]];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M3.2 e2e synthetic change';
  const DUE = '2027-12-08';
  const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
  /** A language of this run only, so that no other content can appear in the lists. */
  const LANG = `qa-${randomBytes(2).toString('hex')}`;
  const serving = (value: string | undefined) => {
    if (value === undefined) delete process.env[CONTENT_SERVING_SETTING];
    else process.env[CONTENT_SERVING_SETTING] = value;
  };

  const source = async () =>
    (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;

  const item = async (over: Record<string, unknown> = {}, rules: Array<{ key: string; version: number }> = []) => {
    const sourceId = await source();
    const key = `e2e-${randomUUID()}`;
    const body = (await http().post(`${BASE}/content`).set(as('author')).send({
      key, language: LANG, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice',
      title: `Title ${key}`, body: `Body ${key}`, evidenceSourceIds: [sourceId], reason, ...over,
    }).expect(201)).body;
    const path = `${BASE}/content/${body.id}/versions/${body.versions[0].id}`;
    if (rules.length) await http().put(`${path}/rules`).set(as('author')).send({ rules, reason }).expect(200);
    return { key: body.key as string, language: body.language as string, item: body.id as string, version: body.versions[0].id as string, sourceId, path };
  };
  type Item = Awaited<ReturnType<typeof item>>;
  const submit = (i: Item) => http().post(`${i.path}/submit`).set(as('author')).send({ reason }).expect(200);
  const approve = (i: Item) => http().post(`${i.path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, languageRead: i.language }).expect(200);
  const publish = (i: Item) => http().post(`${i.path}/publish`).set(as('reviewer')).send({ reason }).expect(200);
  const published = async (over: Record<string, unknown> = {}, rules: Array<{ key: string; version: number }> = []) => {
    const i = await item(over, rules);
    await submit(i);
    await approve(i);
    await publish(i);
    return i;
  };
  const read = (i: Item, language = LANG) => http().get(`/content/${i.key}?language=${language}`).set(her);
  const list = async (query = '') => (await http().get(`/content?language=${LANG}&limit=50${query}`).set(her).expect(200)).body as { data: Array<Record<string, unknown> & { key: string }>; nextCursor: string | null };
  const listedKeys = async (query = '') => (await list(query)).data.map((row) => row.key);
  const gone = async (i: Item) => {
    await read(i).expect(404);
    expect(await listedKeys()).not.toContain(i.key);
  };

  const rule = async () => {
    const key = `e2e-rule-${randomUUID()}`;
    const definition = { healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic', requiredInputs: ['synthetic.input'], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', evidenceSourceIds: [await source()] };
    const created = (await http().post(`${BASE}/rules`).set(as('author')).send({ key, kind: 'CALCULATION_METHOD', ...definition, reason }).expect(201)).body;
    const approveVersion = async (versionId: string) => {
      await http().post(`${BASE}/rules/${created.id}/versions/${versionId}/submit`).set(as('author')).send({ reason }).expect(200);
      await http().post(`${BASE}/rules/${created.id}/versions/${versionId}/approve`).set(as('reviewer')).send({ nextReviewDueOn: DUE, reason }).expect(200);
    };
    await approveVersion(created.versions[0].id);
    return {
      key,
      supersede: async () => approveVersion((await http().post(`${BASE}/rules/${created.id}/versions`).set(as('author')).send({ ...definition, reason }).expect(201)).body.id),
      retire: () => http().post(`${BASE}/rules/${created.id}/versions/${created.versions[0].id}/retire`).set(as('reviewer')).send({ reason }).expect(200),
    };
  };

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    serving('enabled');
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m32c-${name}`));
    const patient = await createVerifiedAccount(app, prisma);
    users.push(patient.userId);
    herId = patient.userId;
    her = { Authorization: `Bearer ${(await login(app, patient)).accessToken}` };
  }, 180_000);

  afterAll(async () => {
    for (const [name, value] of [[CONTENT_PUBLISHING_SETTING, saved[0]], [CONTENT_SERVING_SETTING, saved[1]]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('gives a patient nothing, as if it did not exist, unless serving is exactly enabled', async () => {
    const i = await published();
    try {
      for (const value of [undefined, '', 'true', 'ENABLED', 'disabled']) {
        serving(value);
        await http().get(`/content?language=${LANG}`).set(her).expect(404);
        await http().get(`/content/${i.key}?language=${LANG}`).set(her).expect(404);
        // the same whether or not the request would be valid
        await http().get('/content').set(her).expect(404);
        // sign-in comes first, as on every patient route
        for (const headers of [as('reviewer'), {}]) await http().get(`/content?language=${LANG}`).set(headers).expect(401);
      }
    } finally {
      serving('enabled');
    }
    await read(i).expect(200);
  });

  it('needs a patient sign-in; a staff or no token is refused', async () => {
    const i = await published();
    for (const headers of [as('reviewer'), {}]) {
      await http().get(`/content?language=${LANG}`).set(headers).expect(401);
      await http().get(`/content/${i.key}?language=${LANG}`).set(headers).expect(401);
    }
  });

  it('returns the published text with its review and sources, and nothing internal', async () => {
    const i = await published();
    const response = await read(i).expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const row = await prisma.contentVersion.findUniqueOrThrow({ where: { id: i.version } });
    expect(response.body).toEqual({
      key: i.key, language: LANG, healthDomain: 'general-womens-health', contentClass: 'GENERAL_EDUCATION', version: 1,
      title: `Title ${i.key}`, body: `Body ${i.key}`, publishedAt: row.publishedAt!.toISOString(),
      review: { clinicallyReviewed: true, lastReviewedOn: row.lastReviewedOn!.toISOString().slice(0, 10), nextReviewDueOn: DUE },
      sources: [{ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', edition: null, reference: null, publicationYear: 2024 }],
      warnings: [],
    });
    const listed = (await list()).data.find((entry) => entry.key === i.key)!;
    expect(Object.keys(listed).sort()).toEqual(['contentClass', 'healthDomain', 'key', 'language', 'publishedAt', 'review', 'title', 'version', 'warnings']);
    for (const id of [staff.get('author')!.staffId, staff.get('reviewer')!.staffId]) expect(JSON.stringify([response.body, listed])).not.toContain(id);
  });

  it('never returns a draft, a version in review, an approved one or a retired one', async () => {
    const draft = await item();
    await gone(draft);
    await submit(draft);
    await gone(draft);
    await approve(draft);
    await gone(draft);
    await publish(draft);
    await read(draft).expect(200);
    await http().post(`${draft.path}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    await gone(draft);
  });

  it('shows only the newest publication, and keeps showing it while a successor is drafted and approved', async () => {
    const i = await published();
    const next = (await http().post(`${BASE}/content/${i.item}/versions`).set(as('author')).send({ title: 'Second', body: 'Second body', evidenceSourceIds: [i.sourceId], reason }).expect(201)).body;
    const second: Item = { ...i, version: next.id, path: `${BASE}/content/${i.item}/versions/${next.id}` };
    await submit(second);
    await approve(second);
    expect((await read(i).expect(200)).body).toMatchObject({ version: 1, body: `Body ${i.key}` });
    await publish(second);
    expect((await read(i).expect(200)).body).toMatchObject({ version: 2, body: 'Second body' });
    expect((await listedKeys()).filter((key) => key === i.key)).toHaveLength(1);
  });

  it('serves the language asked for or nothing, filters by domain, and pages by key', async () => {
    const i = await published({ healthDomain: 'pmdd' });
    await read(i, 'en').expect(404);
    await http().get(`/content/${i.key}`).set(her).expect(400);
    await http().get('/content').set(her).expect(400);
    expect(await listedKeys('&healthDomain=pmdd')).toEqual([i.key]);
    expect(await listedKeys('&healthDomain=fertility')).toEqual([]);
    for (const bad of ['&healthDomain=nonsense', '&limit=0', '&limit=51', '&cursor=Not%20A%20Key', '&userId=x']) {
      await http().get(`/content?language=${LANG}${bad}`).set(her).expect(400);
    }
    for (const unknown of ['no-such-item', 'Not%20A%20Key', "x'--"]) await http().get(`/content/${unknown}?language=${LANG}`).set(her).expect(404);

    const all = (await list()).data.map((row) => row.key);
    expect(all).toEqual([...all].sort());
    const walked: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: Array<{ key: string }>; nextCursor: string | null } = (await http().get(`/content?language=${LANG}&limit=2${cursor ? `&cursor=${cursor}` : ''}`).set(her).expect(200)).body;
      expect(page.data.length).toBeLessThanOrEqual(2);
      walked.push(...page.data.map((row) => row.key));
      cursor = page.nextCursor;
    } while (cursor);
    expect(walked).toEqual(all);
    const elsewhere = await published({ language: `zz-${randomBytes(2).toString('hex')}` });
    expect(await listedKeys()).not.toContain(elsewhere.key);
  }, 60_000);

  it('fills its pages with servable items: withdrawn ones are left out before paging, not after', async () => {
    const language = `pg-${randomBytes(2).toString('hex')}`;
    const r = await rule();
    const make = async (letter: string, rules: Array<{ key: string; version: number }> = []) => published({ language, key: `${letter}-${randomUUID()}` }, rules);
    const bySource = await make('a');
    const byRule = await make('b', [{ key: r.key, version: 1 }]);
    const first = await make('c');
    const second = await make('d');
    await http().post(`${BASE}/evidence-sources/${bySource.sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    await r.retire();
    const page = (await http().get(`/content?language=${language}&limit=2`).set(her).expect(200)).body;
    expect(page.data.map((row: { key: string }) => row.key)).toEqual([first.key, second.key]);
    expect(page.nextCursor).toBeNull();
    expect(byRule.key).not.toBe(first.key);
  }, 60_000);

  it('withdraws content whose source or rule is retired (D6, G1)', async () => {
    const bySource = await published();
    await http().post(`${BASE}/evidence-sources/${bySource.sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    await gone(bySource);

    const r = await rule();
    const byRule = await published({}, [{ key: r.key, version: 1 }]);
    await r.supersede();
    // a newer rule version alone neither withdraws nor warns the reader
    expect((await read(byRule).expect(200)).body.warnings).toEqual([]);
    await r.retire();
    await gone(byRule);
  }, 60_000);

  it('warns about a changed or lapsed source and an overdue review, showing the sources as reviewed (G3, D7)', async () => {
    const changed = await published();
    await http().patch(`${BASE}/evidence-sources/${changed.sourceId}`).set(as('reviewer')).send({ title: 'Edited after the review', reason }).expect(200);
    const body = (await read(changed).expect(200)).body;
    expect(body.warnings).toEqual(['SOURCE_CHANGED_SINCE_REVIEW']);
    expect(body.sources[0].title).toBe('Synthetic guideline');

    const lapsed = await published();
    await prisma.evidenceSource.update({ where: { id: lapsed.sourceId }, data: { nextAssessmentDue: new Date('2020-01-01') } });
    expect((await read(lapsed).expect(200)).body.warnings).toEqual(['SOURCE_ASSESSMENT_LAPSED']);

    const overdue = await published();
    await prisma.contentVersion.update({ where: { id: overdue.version }, data: { lastReviewedOn: new Date('2020-01-01'), nextReviewDueOn: new Date('2020-02-01') } });
    expect((await read(overdue).expect(200)).body.warnings).toEqual(['REVIEW_OVERDUE']);
    expect((await list()).data.find((row) => row.key === overdue.key)!.warnings).toEqual(['REVIEW_OVERDUE']);
  }, 60_000);

  it('is never labelled reviewed without a review record of exactly this text (GOV-036)', async () => {
    const i = await published();
    await read(i).expect(200);
    // forced past the append-only guard: a record that no longer matches the text
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`ALTER TABLE "ContentReview" DISABLE TRIGGER "ContentReview_append_only"`),
      prisma.$executeRawUnsafe(`UPDATE "ContentReview" SET "bodySha256" = repeat('0', 64) WHERE "contentVersionId" = '${i.version}'`),
      prisma.$executeRawUnsafe(`ALTER TABLE "ContentReview" ENABLE TRIGGER "ContentReview_append_only"`),
    ]);
    await gone(i);
  });

  it('stores, audits and logs nothing about what she reads (D10)', async () =>
    // TD-126: the total count stays; background jobs are held so that only the reads could add to it
    whileQuiet(app, ALL_WORKERS, async () => {
      const i = await published();
      const counts = async () => [await prisma.auditEvent.count(), await prisma.auditEvent.count({ where: { OR: [{ actorId: herId }, { subjectId: herId }] } }), await prisma.idempotencyRecord.count({ where: { userId: herId } })];
      const before = await counts();
      const written: string[] = [];
      const spies = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => (written.push(String(chunk)), true)) as never));
      try {
        await read(i).expect(200);
        await list();
        await http().get(`/content/${i.key}?language=en`).set(her).expect(404);
        await new Promise((resolve) => setTimeout(resolve, 200));
      } finally {
        spies.forEach((spy) => spy.mockRestore());
      }
      expect(await counts()).toEqual(before);
      expect(written.join('')).not.toContain(i.key);
      expect(written.join('')).not.toContain(LANG);
    }));
});
