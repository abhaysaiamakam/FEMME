import { randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { CONTENT_SERVING_SETTING } from '../src/modules/governance/content-serving.guard.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M3.4 stage C: help resources and the wording check. All content, sources and reviewers are synthetic. */
describe('safety content (e2e, M3.4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  let her: { Authorization: string };
  const saved = [process.env[CONTENT_PUBLISHING_SETTING], process.env[CONTENT_SERVING_SETTING]];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M3.4 e2e synthetic change';
  const DUE = '2027-12-08';
  /** A language and region of this run only, so that no other content can appear in the lists. */
  const LANG = `qs-${randomBytes(2).toString('hex')}`;
  const REGION = 'zz';

  const approved = async (key: string, title: string, body: string) => {
    const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
    const sourceId = (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
    const item = (await http().post(`${BASE}/content`).set(as('author')).send({ key, language: LANG, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title, body, evidenceSourceIds: [sourceId], reason }).expect(201)).body;
    const path = `${BASE}/content/${item.id}/versions/${item.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, languageRead: LANG }).expect(200);
    return { path, version: item.versions[0].id as string, publish: () => http().post(`${path}/publish`).set(as('reviewer')).send({ reason }) };
  };
  const today = new Date().toISOString().slice(0, 10);
  const resource = (region: string) => JSON.stringify({ format: 'help-resource/1', region, language: LANG, service: 'Synthetic line', contact: 'SYNTHETIC-CONTACT', officialPage: 'https://example.invalid/help', checkedBy: 'A synthetic person', checkedOn: today, expiresOn: today });
  const help = (query = '') => http().get(`/health/safety/help?language=${LANG}&region=${REGION}${query}`).set(her);

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m34c-${name}`));
    const patient = await createVerifiedAccount(app, prisma);
    users.push(patient.userId);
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

  it('answers with its boundary and no resource while none is approved', async () => {
    const answer = await help().expect(200);
    expect(answer.body).toEqual({ notice: 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE', region: REGION, language: LANG, state: 'NONE_VERIFIED', resources: [], unavailable: [] });
    expect(answer.headers['cache-control']).toBe('private, no-store');
    const india = await http().get(`/health/safety/help?language=${LANG}`).set(her).expect(200);
    expect(india.body.region).toBe('in');
  });

  it('lists only published resources of that region, and nothing while serving is off', async () => {
    const key = `safety-help-${REGION}-${randomUUID().slice(0, 8)}`;
    const mine = await approved(key, 'Synthetic help', resource(REGION));
    const elsewhere = await approved(`safety-help-yy-${randomUUID().slice(0, 8)}`, 'Synthetic other', resource('yy'));
    expect((await help().expect(200)).body.state).toBe('NONE_VERIFIED');
    await mine.publish().expect(200);
    await elsewhere.publish().expect(200);
    const listed = (await help().expect(200)).body;
    expect(listed.state).toBe('VERIFIED');
    expect(listed.resources.map((item: { key: string }) => item.key)).toEqual([key]);
    expect(listed.resources[0]).toMatchObject({ service: 'Synthetic line', contact: 'SYNTHETIC-CONTACT', review: { clinicallyReviewed: true } });
    expect((await http().get(`/health/safety/help?language=${LANG}x&region=${REGION}`).set(her).expect(200)).body.resources).toEqual([]);
    process.env[CONTENT_SERVING_SETTING] = 'disabled';
    expect((await help().expect(200)).body).toMatchObject({ state: 'NONE_VERIFIED', resources: [], notice: 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE' });
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
  });

  it('needs a signed-in user and a well-formed question', async () => {
    await http().get(`/health/safety/help?language=${LANG}`).expect(401);
    await http().get('/health/safety/help').set(her).expect(400);
    await help('&extra=1').expect(400);
    await http().get(`/health/safety/help?language=${LANG}&region=INDIA`).set(her).expect(400);
  });

  it('refuses to publish reassurance or a cause said of her, and leaves the text unpublished', async () => {
    for (const [title, body, kind] of [
      ['Synthetic title', 'There is nothing to worry about.', 'FALSE_REASSURANCE'],
      ['Your pain is caused by stress', 'Synthetic body', 'CAUSE_ABOUT_HER'],
    ]) {
      const item = await approved(`e2e-${randomUUID()}`, title, body);
      const refused = await item.publish().expect(409);
      expect(refused.body).toMatchObject({ error: 'CONTENT_WORDING_NOT_ALLOWED' });
      expect(refused.body.message).toContain(kind);
      expect(refused.body.message).not.toMatch(/worry|stress/i);
      expect((await prisma.contentVersion.findUniqueOrThrow({ where: { id: item.version } })).status).toBe('APPROVED');
    }
  });
});
