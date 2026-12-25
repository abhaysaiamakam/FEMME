import { randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { CONTENT_SERVING_SETTING } from '../src/modules/governance/content-serving.guard.js';
import { HelpResourcesService } from '../src/modules/safety/help-resources.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/** M10.8 stages A and B, against the acceptance criteria of the plan's section 7. Synthetic data only. */
describe('PMDD module (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved = [process.env.FEMME_CONDITION_MODULES, process.env[CONTENT_PUBLISHING_SETTING], process.env[CONTENT_SERVING_SETTING]];
  const users: string[] = [];
  const staff = new Map<string, TestStaff>();
  let her: { Authorization: string };
  let herId: string;
  let other: { Authorization: string };
  const http = () => request(app.getHttpServer());
  const DAYS = '/health/modules/pmdd/days';
  const NOTICE = 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE';
  const LANG = `qp-${randomBytes(2).toString('hex')}`;
  const REGION = 'zy';

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };

  beforeAll(async () => {
    process.env.FEMME_CONDITION_MODULES = 'preview';
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    process.env[CONTENT_SERVING_SETTING] = 'enabled';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const first = await account();
    her = first.auth;
    herId = first.id;
    other = (await account()).auth;
    for (const name of ['author', 'reviewer']) staff.set(name, await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], `m108-${name}`));
  }, 180_000);

  afterAll(async () => {
    for (const [name, value] of [['FEMME_CONDITION_MODULES', saved[0]], [CONTENT_PUBLISHING_SETTING, saved[1]], [CONTENT_SERVING_SETTING, saved[2]]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('is offered when she records PMDD, and takes no entry until she switches it on', async () => {
    const condition = await http().post('/health/conditions').set(her).send({ name: 'PMDD', status: 'ACTIVE' }).expect(201);
    expect(condition.body.moduleOffer).toMatchObject({ moduleKey: 'pmdd', reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
    await http().post(DAYS).set(her).send({ day: '2026-03-10', anxiety: 'SEVERE' }).expect(404);
    await http().get('/health/modules/pmdd').set(her).expect(404);
    await http().put('/health/profile/me/modules/pmdd').set(her).send({ enabled: true }).expect(200);
  });

  let entryId: string;
  it('saves a day in plain words with the notice, whatever she rated (S1, S2, R1, R2)', async () => {
    const severe = await http().post(DAYS).set(her).send({ day: '2026-03-10', anxiety: 'SEVERE', lowMood: 'NONE' }).expect(201);
    entryId = severe.body.id;
    expect(severe.body).toMatchObject({ anxiety: 'SEVERE', lowMood: 'NONE', irritability: 'NOT_SAID', kind: 'PRIVATE_DAILY_ENTRY', sharing: 'NEVER', cycle: { cycleDay: null, periodStartedOn: null } });
    const mild = await http().post(DAYS).set(her).send({ day: '2026-03-11', anxiety: 'NONE' }).expect(201);
    expect(mild.body.safety).toEqual(severe.body.safety);
    expect(severe.body.safety).toEqual({ notice: NOTICE, region: 'in', helpState: 'NONE_VERIFIED', help: '/health/safety/help' });
    expect(JSON.stringify(severe.body)).not.toMatch(/score|"total"|average|you are (safe|well|fine)/i);
  });

  it('works out the cycle day from her periods at each read (C1, C3, C6)', async () => {
    const period = await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-01' }).expect(201);
    expect((await http().get(`${DAYS}/${entryId}`).set(her).expect(200)).body.cycle).toEqual({ periodStartedOn: '2026-03-01', cycleDay: 10, daysBeforeNextPeriod: null });
    await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-29' }).expect(201);
    expect((await http().get(`${DAYS}/${entryId}`).set(her).expect(200)).body.cycle.daysBeforeNextPeriod).toBe(19);
    await http().delete(`/health/cycles/${period.body.id}`).set(her).expect(200);
    expect((await http().get(`${DAYS}/${entryId}`).set(her).expect(200)).body.cycle.cycleDay).toBeNull();
  });

  it('ignores a period she set aside as a duplicate (C5)', async () => {
    const kept = await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-02' }).expect(201);
    const extra = await http().post('/health/cycles').set(her).send({ periodStart: '2026-03-06' }).expect(201);
    expect((await http().get(`${DAYS}/${entryId}`).set(her).expect(200)).body.cycle.cycleDay).toBe(5);
    await http().post('/health/duplicates/decisions').set(her).send({ type: 'PERIOD', recordIds: [kept.body.id, extra.body.id], choice: 'SAME_THING', keptId: kept.body.id }).expect(201);
    expect((await http().get(`${DAYS}/${entryId}`).set(her).expect(200)).body.cycle).toMatchObject({ periodStartedOn: '2026-03-02', cycleDay: 9 });
    await prisma.cycleRecord.deleteMany({ where: { id: { in: [extra.body.id, kept.body.id] } } });
  });

  it('refuses what is wrong and writes nothing (E1, E5, S5)', async () => {
    await http().post(DAYS).set(her).send({ day: '2026-03-10', anxiety: 'NONE' }).expect(409);
    for (const body of [
      { day: '2026-03-12' }, { day: '2099-01-01', anxiety: 'NONE' }, { day: '1899-12-31', anxiety: 'NONE' }, { day: '2026-02-30', anxiety: 'NONE' },
      { day: '2026-03-12', anxiety: 'EXTREME' }, { day: '2026-03-12', anxiety: 3 }, { day: '2026-03-12', anxiety: null }, { day: '2026-03-12', anxiety: 'NONE', selfHarm: 'NONE' },
      { day: '2026-03-12', anxiety: 'NONE', userId: 'someone' }, { day: '2026-03-12', anxiety: 'NONE', note: 'text' },
    ]) await http().post(DAYS).set(her).send(body).expect(400);
    await http().patch(`${DAYS}/${entryId}`).set(her).send({ expectedRevision: 1 }).expect(400);
    expect(await prisma.pmddDay.count({ where: { userId: herId } })).toBe(2);
  });

  it('keeps each correction, and refuses a stale or repeated one (E2, E3, E4, E6, E7)', async () => {
    const changed = await http().patch(`${DAYS}/${entryId}`).set(her).send({ anxiety: 'NOT_SAID', irritability: 'A_LITTLE', expectedRevision: 1, revisionReason: 'USER_CORRECTION' }).expect(200);
    expect(changed.body).toMatchObject({ anxiety: 'NOT_SAID', irritability: 'A_LITTLE', revision: 2, corrected: true, safety: { notice: NOTICE } });
    await http().patch(`${DAYS}/${entryId}`).set(her).send({ anxiety: 'SEVERE', expectedRevision: 1 }).expect(409);
    await http().patch(`${DAYS}/${entryId}`).set(her).send({ day: '2026-03-11', expectedRevision: 2 }).expect(409);
    const history = await http().get(`/health/records/pmdd-days/${entryId}/revisions`).set(her).expect(200);
    expect(history.body.revisions).toHaveLength(1);
    expect(history.body.revisions[0].snapshot.anxiety).toBe('SEVERE');
    await http().get(`/health/records/pmdd-days/${entryId}/revisions`).set(other).expect(404);

    const key = randomUUID();
    const once = await http().post(DAYS).set(her).set('Idempotency-Key', key).send({ day: '2026-03-13', dayAffected: 'QUITE_A_LOT' }).expect(201);
    const again = await http().post(DAYS).set(her).set('Idempotency-Key', key).send({ day: '2026-03-13', dayAffected: 'QUITE_A_LOT' }).expect(201);
    expect(again.body.id).toBe(once.body.id);
    expect(await prisma.pmddDay.count({ where: { userId: herId } })).toBe(3);
  });

  it('shows entries and symptom records apart on the page and report (P6, P7, R5)', async () => {
    await http().post('/health/symptoms').set(her).send({ name: 'Low mood', startedAt: '2026-03-09T09:00:00Z' }).expect(201);
    const page = await http().get('/health/modules/pmdd').set(her).expect(200);
    expect(page.body).toMatchObject({ safety: { notice: NOTICE }, dailyEntries: { kind: 'PRIVATE_DAILY_ENTRY', sharing: 'NEVER', total: 3, latest: '2026-03-13' } });
    const report = await http().get('/health/modules/pmdd/report').set(her).expect(200);
    expect(report.body.dailyEntries.items.map((item: { day: string }) => item.day)).toEqual(['2026-03-13', '2026-03-11', '2026-03-10']);
    const symptoms = report.body.sections.find((section: { section: string }) => section.section === 'symptoms').items;
    expect(symptoms).toHaveLength(1);
    expect(symptoms[0]).toMatchObject({ kind: 'SYMPTOM_RECORD', sharing: 'ONLY_UNDER_YOUR_SHARES' });
    expect(await prisma.symptomEntry.count({ where: { userId: herId } })).toBe(1);
  });

  it('summarises what is there now, and keeps nothing old (S1, R4, E6, E7)', async () => {
    const before = await http().get('/health/modules/pmdd/summary').set(her).expect(200);
    expect(before.body).toMatchObject({ version: 'pmdd-monthly@1', safety: { notice: NOTICE }, sharing: 'NEVER', reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
    expect(before.body.months).toMatchObject([{ month: '2026-03', daysRecorded: 3, items: { irritability: { A_LITTLE: 1, NOT_SAID: 2 } } }]);
    const change = (body: object) => http().patch(`${DAYS}/${entryId}`).set(her).send(body);
    await change({ irritability: 'SEVERE' }).expect(400); // E2: a change states its revision
    await change({ irritability: 'SEVERE', expectedRevision: 2 }).expect(200);
    await change({ irritability: 'SEVERE', expectedRevision: 2 }).expect(409); // E7: the retry changes nothing
    await change({ irritability: 'NONE', expectedRevision: 3 }).set('Offline-Operation', randomUUID()).set('Offline-Queued-At', new Date().toISOString()).expect(400);
    expect(await prisma.recordRevision.count({ where: { recordTable: 'PmddDay', recordId: entryId } })).toBe(2);
    const after = await http().get('/health/modules/pmdd/summary').set(her).expect(200);
    expect(after.body.months[0].items.irritability).toMatchObject({ A_LITTLE: 0, SEVERE: 1 });
    expect(await prisma.finding.count({ where: { userId: herId, analysisKey: { startsWith: 'pmdd' } } })).toBe(0);
    expect((await http().get('/health/modules/pmdd/summary').set(other).expect(404)).body).not.toHaveProperty('months');
    const report = await http().get('/health/modules/pmdd/report').set(her).expect(200);
    expect(report.body.dailyEntries.cycles.reduce((total: number, cycle: { daysRecorded: number }) => total + cycle.daysRecorded, 0)).toBe(3);
  });

  it('gives nothing to another account, a full share or the timeline (P1, P2)', async () => {
    const recipient = await account();
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: herId, recipientId: recipient.id, scopes: ['WELLBEING', 'SYMPTOMS', 'REPRODUCTIVE_HEALTH'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    await http().get(`${DAYS}/${entryId}`).set(recipient.auth).expect(404);
    await http().get(`/health/records/pmdd-days/${entryId}/revisions`).set(recipient.auth).expect(404);
    expect((await http().get(DAYS).set(recipient.auth).expect(200)).body.data).toEqual([]);
    await http().get(`${DAYS}/${entryId}`).set(other).expect(404);
    await http().patch(`${DAYS}/${entryId}`).set(other).send({ anxiety: 'NONE', expectedRevision: 1 }).expect(404);
    await http().delete(`${DAYS}/${entryId}`).set(other).expect(404);
    expect((await http().get(DAYS).set(other).expect(200)).body.data).toEqual([]);
    const timeline = await http().get('/health/timeline').set(her).expect(200);
    expect(JSON.stringify(timeline.body)).not.toContain(entryId);
    await http().get(DAYS).expect(401);
  });

  it('logs no rating or day in audit (P3), and reads and deletes still work with the module off', async () => {
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: herId, resourceType: 'PMDD_DAY' } }));
    expect(audits).not.toMatch(/SEVERE|A_LITTLE|QUITE_A_LOT|2026-03-1\d(?!T)|anxiety|lowMood/);
    await http().put('/health/profile/me/modules/pmdd').set(her).send({ enabled: false }).expect(200);
    await http().post(DAYS).set(her).send({ day: '2026-03-14', anxiety: 'NONE' }).expect(404);
    expect((await http().get(DAYS).set(her).expect(200)).body.data).toHaveLength(3);
    await http().delete(`${DAYS}/${entryId}`).set(her).expect(200);
    expect(await prisma.recordRevision.count({ where: { recordTable: 'PmddDay', recordId: entryId } })).toBe(0);
  });

  describe('help resources (H1 to H11, S4)', () => {
    const DUE = '2027-12-08';
    const BASE = '/staff/governance';
    const reason = 'M10.8 e2e synthetic change';
    const as = (name: string) => staffBearer(staff.get(name)!.token);
    const today = new Date().toISOString().slice(0, 10);
    const later = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
    const key = `safety-help-${REGION}-${randomUUID().slice(0, 8)}`;
    const help = () => http().get(`/health/safety/help?language=${LANG}&region=${REGION}`).set(her);
    const body = (change: object = {}) => JSON.stringify({ format: 'help-resource/1', region: REGION, language: LANG, service: 'Synthetic line', contact: 'SYNTHETIC-CONTACT', officialPage: 'https://example.invalid/help', checkedBy: 'A synthetic person', checkedOn: today, expiresOn: later, ...change });

    const approved = async (itemKey: string, text: string) => {
      const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };
      const sourceId = (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: 'Synthetic guideline', publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
      const item = (await http().post(`${BASE}/content`).set(as('author')).send({ key: itemKey, language: LANG, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title: 'Synthetic help', body: text, evidenceSourceIds: [sourceId], reason }).expect(201)).body;
      const path = `${BASE}/content/${item.id}/versions/${item.versions[0].id}`;
      await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
      await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, languageRead: LANG }).expect(200);
      return { path, publish: () => http().post(`${path}/publish`).set(as('reviewer')).send({ reason }) };
    };

    let published: Awaited<ReturnType<typeof approved>>;
    it('publishes only a complete, current check', async () => {
      for (const text of ['Synthetic text', body({ checkedBy: undefined }), body({ expiresOn: '2099-01-01' }), body({ checkedOn: '2025-01-01', expiresOn: '2025-06-01' })]) {
        const item = await approved(`safety-help-${REGION}-${randomUUID().slice(0, 8)}`, text);
        const refused = await item.publish().expect(409);
        expect(refused.body.error).toBe('CONTENT_HELP_RESOURCE_INVALID');
      }
      published = await approved(key, body());
      expect((await help().expect(200)).body).toMatchObject({ state: 'NONE_VERIFIED', resources: [], unavailable: [], notice: NOTICE });
      await published.publish().expect(200);
      expect((await help().expect(200)).body).toMatchObject({ state: 'VERIFIED', resources: [{ key, service: 'Synthetic line', contact: 'SYNTHETIC-CONTACT', expiresOn: later }] });
      expect(await app.get(HelpResourcesService).hasVerified(REGION)).toBe(true);
    });

    it('labels an expired one, without its contact, and lists what is due for staff (H4, H6, H7)', async () => {
      const service = app.get(HelpResourcesService) as unknown as { today: () => string };
      const clock = vi.spyOn(service, 'today').mockReturnValue('2099-01-01');
      try {
        const answer = (await help().expect(200)).body;
        expect(answer).toMatchObject({ state: 'NONE_VERIFIED', resources: [], unavailable: [{ service: 'Synthetic line', status: 'EXPIRED' }], notice: NOTICE });
        expect(JSON.stringify(answer)).not.toMatch(/SYNTHETIC-CONTACT|example\.invalid/);
        const due = await http().get(`${BASE}/help-resources/expiring`).set(as('reviewer')).expect(200);
        expect(due.body).toContainEqual(expect.objectContaining({ key, expired: true }));
      } finally {
        clock.mockRestore();
      }
      await http().get(`${BASE}/help-resources/expiring`).set(her).expect(401);
    });

    it('offers only an independently verified alternative beside an expired one (H5)', async () => {
      const short = `safety-help-${REGION}-${randomUUID().slice(0, 8)}`;
      const item = await approved(short, body({ service: 'Short synthetic line', contact: 'SHORT-CONTACT', expiresOn: today }));
      await item.publish().expect(200);
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      const clock = vi.spyOn(app.get(HelpResourcesService) as unknown as { today: () => string }, 'today').mockReturnValue(tomorrow);
      try {
        const answer = (await help().expect(200)).body;
        expect(answer.state).toBe('VERIFIED');
        expect(answer.resources.map((resource: { key: string }) => resource.key)).toEqual([key]);
        expect(answer.unavailable).toEqual([{ service: 'Short synthetic line', status: 'EXPIRED' }]);
        expect(JSON.stringify(answer)).not.toContain('SHORT-CONTACT');
      } finally {
        clock.mockRestore();
      }
      await http().post(`${item.path}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      await item.publish().expect(409); // H9: a withdrawn check does not come back without a new one
    });

    it('stops offering a withdrawn one at the next request (H8)', async () => {
      await http().post(`${published.path}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      const answer = (await help().expect(200)).body;
      expect(answer).toMatchObject({ state: 'NONE_VERIFIED', resources: [], });
      expect(answer.unavailable).toContainEqual({ service: 'Synthetic line', status: 'UNAVAILABLE' });
      expect(JSON.stringify(answer)).not.toMatch(/SYNTHETIC-CONTACT|example\.invalid/);
      expect(await app.get(HelpResourcesService).hasVerified(REGION)).toBe(false);
    });

    it('answers while content serving is off (S4)', async () => {
      process.env[CONTENT_SERVING_SETTING] = 'disabled';
      expect((await help().expect(200)).body).toMatchObject({ notice: NOTICE, state: 'NONE_VERIFIED', resources: [] });
      process.env[CONTENT_SERVING_SETTING] = 'enabled';
    });
  });
});
