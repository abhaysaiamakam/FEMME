import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { EmailService } from '../src/modules/email/email.service.js';
import { CONTENT_PUBLISHING_SETTING } from '../src/modules/governance/content-publication.service.js';
import { GOVERNANCE_REMINDER_QUEUE } from '../src/modules/governance/governance-reminder.processor.js';
import { GovernanceReportsService, isoWeek } from '../src/modules/governance/governance-reports.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { emailsTo, waitForEmail } from './helpers/mailpit.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M3.2 stage D (GOV-041, GOV-042; D12, D13; TD-70): what is due or flagged, the weekly reminder, the periodic governance
 * review and paging of the governance lists. All synthetic.
 */
describe('governance reports, reminders and paging (e2e, M3.2 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const saved = process.env[CONTENT_PUBLISHING_SETTING];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const reports = () => app.get(GovernanceReportsService);
  const BASE = '/staff/governance';
  const reason = 'M3.2 e2e synthetic change';
  const SUBJECT = 'FEMME governance: reviews are due';
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const date = (days: number) => new Date(`${iso(days)}T00:00:00Z`);
  const weeks: string[] = [];

  const source = async (assessed = true, title = `Synthetic guideline ${randomUUID()}`) =>
    (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({
      type: 'CLINICAL_GUIDELINE', title, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      ...(assessed ? { assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: iso(365) } } : {}),
    }).expect(201)).body.id as string;
  const published = async (title = 'Synthetic title') => {
    const sourceId = await source();
    const body = (await http().post(`${BASE}/content`).set(as('author')).send({ key: `e2e-${randomUUID()}`, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice', title, body: 'Synthetic body', evidenceSourceIds: [sourceId], reason }).expect(201)).body;
    const path = `${BASE}/content/${body.id}/versions/${body.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: iso(365), reason }).expect(200);
    await http().post(`${path}/publish`).set(as('reviewer')).send({ reason }).expect(200);
    return { key: body.key as string, version: body.versions[0].id as string, sourceId };
  };
  const due = (versionId: string, days: number) => prisma.contentVersion.update({ where: { id: versionId }, data: { lastReviewedOn: date(-400), nextReviewDueOn: date(days) } });
  const report = async (who = 'reviewer') => (await http().get(`${BASE}/reports/reviews`).set(as(who)).expect(200)).body;

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const [name, roles] of [
      ['author', [StaffRole.CLINICAL_REVIEWER]], ['reviewer', [StaffRole.CLINICAL_REVIEWER]], ['admin', [StaffRole.ADMIN]],
      ['support', [StaffRole.SUPPORT]], ['security', [StaffRole.SECURITY]], ['none', []],
    ] as Array<[string, StaffRole[]]>) {
      staff.set(name, await createStaff(app, prisma, roles, `m32d-${name}`));
    }
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (saved === undefined) delete process.env[CONTENT_PUBLISHING_SETTING];
    else process.env[CONTENT_PUBLISHING_SETTING] = saved;
    await prisma.governanceDigest.deleteMany({ where: { week: { in: weeks } } });
    // governance reviews are append-only: the guard is lifted for this file's rows only
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`ALTER TABLE "GovernanceReview" DISABLE TRIGGER "GovernanceReview_append_only"`),
      prisma.governanceReview.deleteMany({ where: { recordedById: { in: [...staff.values()].map((s) => s.staffId) } } }),
      prisma.$executeRawUnsafe(`ALTER TABLE "GovernanceReview" ENABLE TRIGGER "GovernanceReview_append_only"`),
    ]);
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('lists what is overdue, due soon, flagged and withdrawn, and counts it', async () => {
    const before = (await report()).counts;
    const overdue = await published();
    const soon = await published();
    const later = await published();
    const withdrawn = await published();
    await due(overdue.version, -1);
    await due(soon.version, 30);
    await due(later.version, 31);
    await http().post(`${BASE}/evidence-sources/${withdrawn.sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    const lapsed = await source();
    const closing = await source();
    const unassessed = await source(false);
    await prisma.evidenceSource.update({ where: { id: lapsed }, data: { nextAssessmentDue: date(-1) } });
    await prisma.evidenceSource.update({ where: { id: closing }, data: { nextAssessmentDue: date(10) } });

    const now = await report('admin');
    const delta = (name: string) => now.counts[name] - before[name];
    expect([delta('contentOverdue'), delta('contentDueSoon'), delta('publishedFlagged'), delta('publishedWithdrawn')]).toEqual([1, 1, 2, 1]);
    expect([delta('sourcesOverdue'), delta('sourcesDueSoon'), delta('sourcesUnassessed')]).toEqual([1, 1, 1]);
    const content = new Map(now.content.map((row: { id: string; overdue: boolean }) => [row.id, row.overdue]));
    expect([content.get(overdue.version), content.get(soon.version), content.has(later.version)]).toEqual([true, false, false]);
    expect(now.flagged.find((row: { versionId: string }) => row.versionId === withdrawn.version)).toMatchObject({ flags: ['SOURCE_RETIRED'], servable: false });
    expect(now.flagged.find((row: { versionId: string }) => row.versionId === overdue.version)).toMatchObject({ flags: ['REVIEW_OVERDUE'], servable: true });
    const sources = new Map(now.sources.map((row: { id: string; overdue: boolean }) => [row.id, row.overdue]));
    expect([sources.get(lapsed), sources.get(closing), sources.get(unassessed)]).toEqual([true, false, false]);
  }, 60_000);

  it('treats today as due, not overdue, and leaves out retired content and retired sources', async () => {
    const today = await published();
    await due(today.version, 0);
    const retired = await published();
    await due(retired.version, -5);
    await http().post(`${BASE}/content/${(await prisma.contentVersion.findUniqueOrThrow({ where: { id: retired.version } })).contentItemId}/versions/${retired.version}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    const gone = await source();
    await prisma.evidenceSource.update({ where: { id: gone }, data: { nextAssessmentDue: date(-5) } });
    await http().post(`${BASE}/evidence-sources/${gone}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    const now = await report();
    expect(now.content.find((row: { id: string }) => row.id === today.version)).toMatchObject({ overdue: false });
    expect(now.content.some((row: { id: string }) => row.id === retired.version)).toBe(false);
    expect(now.sources.some((row: { id: string }) => row.id === gone)).toBe(false);
  }, 60_000);

  it('counts rules whose review is due', async () => {
    const before = (await report()).counts;
    const definition = { healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic', requiredInputs: ['synthetic.input'], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', evidenceSourceIds: [await source()] };
    const key = `e2e-rule-${randomUUID()}`;
    const rule = (await http().post(`${BASE}/rules`).set(as('author')).send({ key, kind: 'CALCULATION_METHOD', ...definition, reason }).expect(201)).body;
    const path = `${BASE}/rules/${rule.id}/versions/${rule.versions[0].id}`;
    await http().post(`${path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${path}/approve`).set(as('reviewer')).send({ nextReviewDueOn: iso(5), reason }).expect(200);
    const now = await report();
    expect(now.counts.rulesDueSoon - before.rulesDueSoon).toBe(1);
    expect(now.rules.find((row: { key: string }) => row.key === key)).toMatchObject({ version: 1, overdue: false });
  });

  it('records a quarterly governance review, and says when the next is overdue', async () => {
    const record = (body: Record<string, unknown>, who = 'admin') => http().post(`${BASE}/periodic-reviews`).set(as(who)).send({ reviewedOn: iso(0), nextDueOn: iso(80), summary: 'Synthetic review of clinical knowledge', reason, ...body });
    for (const bad of [{ reviewedOn: iso(1) }, { nextDueOn: iso(0) }, { nextDueOn: iso(100) }, { reviewedOn: '2026-13-01' }, { reviewedOn: '2026-11-31', nextDueOn: '2027-02-28' }, { reviewedOn: '2026-12-01', nextDueOn: '2027-02-30' }]) {
      expect((await record(bad).expect(400)).body.error).toBe('GOVERNANCE_REVIEW_DATES_INVALID');
    }
    await record({ summary: 'short' }).expect(400);
    await record({ reason: undefined }).expect(400);
    for (const who of ['support', 'security', 'none']) await record({}, who).expect(403);
    const saved = (await record({}).expect(201)).body;
    expect(saved).toMatchObject({ recordedById: staff.get('admin')!.staffId });
    await record({}, 'reviewer').expect(201);
    expect((await report()).governanceReview).toMatchObject({ owner: expect.stringContaining('project owner'), last: { reviewedOn: iso(0), nextDueOn: iso(80) }, overdue: false });
    expect((await reports().report(new Date(Date.now() + 81 * 86_400_000))).governanceReview.overdue).toBe(true);
    expect((await http().get(`${BASE}/periodic-reviews`).set(as('admin')).expect(200)).body.map((r: { id: string }) => r.id)).toContain(saved.id);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { resourceId: saved.id } });
    expect(event.metadata).toEqual({ operation: 'governance_review_recorded', reason });
  });

  it('keeps the report and the reviews from everyone without the permission', async () => {
    const patient = await createVerifiedAccount(app, prisma);
    users.push(patient.userId);
    const her = { Authorization: `Bearer ${(await login(app, patient)).accessToken}` };
    for (const path of ['reports/reviews', 'periodic-reviews']) {
      for (const who of ['support', 'security', 'none']) await http().get(`${BASE}/${path}`).set(as(who)).expect(403);
      await http().get(`${BASE}/${path}`).set(her).expect(401);
      await http().get(`${BASE}/${path}`).expect(401);
    }
  });

  it('reminds active clinical reviewers once a week, with counts only', async () => {
    const secret = `SENTINEL-TITLE-${randomUUID()}`;
    const item = await published(secret);
    await due(item.version, -1);
    const former = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm32d-former');
    await prisma.staffRoleAssignment.updateMany({ where: { staffId: former.staffId }, data: { revokedAt: new Date(), revokedById: staff.get('admin')!.staffId, revokeReason: 'Synthetic revocation for the test' } });
    const monday = new Date('2031-03-03T09:00:00Z');
    weeks.push(isoWeek(monday), isoWeek(new Date(monday.getTime() + 7 * 86_400_000)));
    await prisma.governanceDigest.deleteMany({ where: { week: { in: weeks } } });
    const since = new Date(Date.now() - 1_000);
    const first = await reports().remind(monday);
    expect(first).toMatchObject({ sent: expect.any(Number) });
    const mail = await waitForEmail(staff.get('reviewer')!.email, SUBJECT, since);
    expect(mail.Text).toMatch(/contentOverdue: \d+/);
    expect(mail.Text).not.toMatch(/SENTINEL|e2e-|Synthetic/);
    for (const who of ['admin', 'support', 'none']) expect(await emailsTo(staff.get(who)!.email, since)).not.toContain(SUBJECT);
    expect(await emailsTo(former.email, since)).not.toContain(SUBJECT);
    // the same week again, even days later or at the same moment, sends nothing
    expect(await reports().remind(new Date(monday.getTime() + 5 * 86_400_000))).toEqual({ skipped: 'ALREADY_SENT' });
    const row = await prisma.governanceDigest.findUniqueOrThrow({ where: { week: isoWeek(monday) } });
    expect(row.recipients).toBe((first as { sent: number }).sent);
    const next = new Date(monday.getTime() + 7 * 86_400_000);
    const send = vi.spyOn(app.get(EmailService), 'sendGovernanceDigestEmail');
    send.mockImplementation(async (recipient) => {
      if (recipient === staff.get('reviewer')!.email) throw new Error('synthetic delivery failure');
    });
    const results = await Promise.all([reports().remind(next), reports().remind(next), reports().remind(next)]);
    expect(results.filter((r) => 'sent' in r)).toHaveLength(1);
    const delivered = (results.find((r) => 'sent' in r) as { sent: number }).sent;
    expect(delivered).toBe(send.mock.calls.length - 1);
    send.mockRestore();
  }, 60_000);

  it('sends nothing when nothing needs attention, and runs daily', async () => {
    const spy = vi.spyOn(reports(), 'report').mockResolvedValue({ counts: { contentOverdue: 0, governanceReviewOverdue: 0 } } as never);
    const when = new Date('2032-03-01T09:00:00Z');
    weeks.push(isoWeek(when));
    expect(await reports().remind(when)).toEqual({ skipped: 'NOTHING_DUE' });
    expect(await prisma.governanceDigest.count({ where: { week: isoWeek(when) } })).toBe(0);
    spy.mockRestore();
    const schedulers = await app.get<Queue>(getQueueToken(GOVERNANCE_REMINDER_QUEUE)).getJobSchedulers();
    expect(schedulers.map((s) => [s.key, Number(s.every)])).toEqual([['remind', 86_400_000]]);
  });

  it('pages every governance list without changing the body it returns', async () => {
    for (let i = 0; i < 3; i += 1) await published();
    for (const [path, id] of [['content', 'id'], ['evidence-sources', 'id'], ['rules', 'id'], ['content/published', 'versionId']] as const) {
      const all = await http().get(`${BASE}/${path}`).set(as('reviewer')).expect(200);
      expect(Array.isArray(all.body), path).toBe(true);
      const ids = (all.body as Array<Record<string, string>>).map((row) => row[id]);
      const walked: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 4; page += 1) {
        const response = await http().get(`${BASE}/${path}?limit=1${cursor ? `&cursor=${cursor}` : ''}`).set(as('reviewer')).expect(200);
        walked.push(...(response.body as Array<Record<string, string>>).map((row) => row[id]));
        cursor = response.headers['x-next-cursor'];
        if (!cursor) break;
      }
      expect(walked, path).toEqual(ids.slice(0, walked.length));
      expect(walked.length, path).toBe(Math.min(ids.length, 4));
      const whole = await http().get(`${BASE}/${path}?limit=200`).set(as('reviewer')).expect(200);
      // a header only when there is more
      if (ids.length < 200) expect(whole.headers['x-next-cursor'], path).toBeUndefined();
      for (const bad of ['limit=0', 'limit=201', 'cursor=not%20an%20id']) await http().get(`${BASE}/${path}?${bad}`).set(as('reviewer')).expect(400);
    }
  }, 60_000);
});
