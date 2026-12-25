import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_CHECKLIST_VERSION, ContentReviewService } from '../src/modules/governance/content-review.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M3.2 stage A (GOV-010, GOV-011, GOV-041; D3, D4, D15; R-34): submitting, reviewing and commenting. Nothing is published
 * or served to a patient. All content is synthetic.
 */
describe('content review workflow (e2e, M3.2 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M3.2 e2e synthetic change';
  const DUE = '2027-12-08';

  const source = async () =>
    (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic guideline ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE },
    }).expect(201)).body.id as string;

  /** A draft by `author`, citing an assessed source unless told not to. */
  const draft = async (cited = true) => {
    const body = (await http().post(`${BASE}/content`).set(as('author')).send({
      key: `e2e-${randomUUID()}`, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice',
      title: 'Synthetic title', body: `SENTINEL-BODY-${randomUUID()}`, reason, ...(cited ? { evidenceSourceIds: [await source()] } : {}),
    }).expect(201)).body;
    const item = body.id as string;
    const version = body.versions[0].id as string;
    return { item, version, path: `${BASE}/content/${item}/versions/${version}` };
  };
  type Draft = Awaited<ReturnType<typeof draft>>;
  const submit = (d: Draft, who = 'author') => http().post(`${d.path}/submit`).set(as(who)).send({ reason });
  const approve = (d: Draft, who = 'reviewer', over: Record<string, unknown> = {}) => http().post(`${d.path}/approve`).set(as(who)).send({ reviewRound: 1, nextReviewDueOn: DUE, reason, ...over });
  const changes = (d: Draft, who = 'reviewer', over: Record<string, unknown> = {}) => http().post(`${d.path}/request-changes`).set(as(who)).send({ reviewRound: 1, comment: 'SENTINEL-COMMENT please change', reason, ...over });
  const comment = (d: Draft, who = 'reviewer', text = 'SENTINEL-COMMENT note') => http().post(`${d.path}/comments`).set(as(who)).send({ comment: text, reason });
  const reviews = async (d: Draft) => (await http().get(`${d.path}/reviews`).set(as('reviewer')).expect(200)).body as Array<Record<string, unknown>>;
  const row = (d: Draft) => prisma.contentVersion.findUniqueOrThrow({ where: { id: d.version } });
  const audits = (d: Draft) => prisma.auditEvent.findMany({ where: { resourceId: d.version }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const [name, roles] of [
      ['author', [StaffRole.CLINICAL_REVIEWER]], ['reviewer', [StaffRole.CLINICAL_REVIEWER]], ['second', [StaffRole.CLINICAL_REVIEWER]],
      ['admin', [StaffRole.ADMIN]], ['support', [StaffRole.SUPPORT]], ['security', [StaffRole.SECURITY]], ['none', []],
    ] as Array<[string, StaffRole[]]>) {
      staff.set(name, await createStaff(app, prisma, roles, `m32-${name}`));
    }
  }, 180_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m32_fail_audit" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m32_fail_audit"()`);
  });

  afterAll(async () => {
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('goes from draft through changes to approval, keeping every decision and comment', async () => {
    const d = await draft();
    expect((await submit(d).expect(200)).body).toMatchObject({ status: 'IN_REVIEW', reviewRound: 1 });
    const text = (await row(d)).body;
    await comment(d, 'second').expect(201);
    await comment(d, 'author', 'a reply from the author').expect(201);
    expect((await changes(d).expect(200)).body).toMatchObject({ status: 'DRAFT', reviewRound: 1, reviewerId: null });
    // neither a comment nor a change request alters the text
    expect((await row(d)).body).toBe(text);

    await http().put(d.path).set(as('author')).send({ title: 'Synthetic title', body: 'Synthetic corrected body', evidenceSourceIds: [await source()], reason }).expect(200);
    expect((await submit(d).expect(200)).body.reviewRound).toBe(2);
    // a reviewer who read the first round cannot approve the second unseen
    expect((await approve(d).expect(409)).body.error).toBe('CONTENT_REVIEW_STALE');
    expect((await changes(d).expect(409)).body.error).toBe('CONTENT_REVIEW_STALE');
    const approved = (await approve(d, 'reviewer', { reviewRound: 2, comment: 'checked' }).expect(200)).body;
    expect(approved).toMatchObject({ status: 'APPROVED', reviewerId: staff.get('reviewer')!.staffId, publishedAt: null });
    expect(approved.nextReviewDueOn.slice(0, 10)).toBe(DUE);

    const records = await reviews(d);
    expect(records.map((r) => [r.decision, r.reviewRound, r.reviewerId, r.checklistVersion])).toEqual([
      ['COMMENT', 1, staff.get('second')!.staffId, CONTENT_CHECKLIST_VERSION],
      ['COMMENT', 1, staff.get('author')!.staffId, CONTENT_CHECKLIST_VERSION],
      ['CHANGES_REQUESTED', 1, staff.get('reviewer')!.staffId, CONTENT_CHECKLIST_VERSION],
      ['APPROVED', 2, staff.get('reviewer')!.staffId, CONTENT_CHECKLIST_VERSION],
    ]);
    expect(records[3].bodySha256).toBe((await row(d)).bodySha256);
    expect((records[3].sources as Array<{ reliability: string }>).map((s) => s.reliability)).toEqual(['HIGH']);

    const events = (await audits(d)).map((e) => (e.metadata as { operation: string }).operation);
    expect(events).toEqual(['content_version_submitted', 'content_version_commented', 'content_version_commented', 'content_version_changes_requested', 'content_draft_edited', 'content_version_submitted', 'content_version_approved']);
    expect(JSON.stringify(await audits(d))).not.toMatch(/SENTINEL|corrected body/);
  }, 60_000);

  it('lets only the author submit, only a draft, and never lets the author decide', async () => {
    const d = await draft();
    expect((await submit(d, 'reviewer').expect(403)).body.error).toBe('CONTENT_DRAFT_AUTHOR_ONLY');
    expect((await approve(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    await submit(d).expect(200);
    expect((await submit(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    for (const call of [approve(d, 'author'), changes(d, 'author')]) expect((await call.expect(403)).body.error).toBe('CONTENT_REVIEWER_IS_AUTHOR');
    await approve(d).expect(200);
    for (const call of [approve(d, 'second'), changes(d, 'second')]) expect((await call.expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    // feedback on an approved version is still possible
    await comment(d, 'second').expect(201);
    expect(await reviews(d)).toHaveLength(2);
  });

  it('is for clinical reviewers; administrators may only read; everyone else is refused', async () => {
    const d = await draft();
    await submit(d).expect(200);
    const patient = await createVerifiedAccount(app, prisma);
    users.push(patient.userId);
    const her = { Authorization: `Bearer ${(await login(app, patient)).accessToken}` };
    const calls: Array<[string, Record<string, unknown>]> = [
      ['submit', { reason }], ['approve', { reviewRound: 1, nextReviewDueOn: DUE, reason }],
      ['request-changes', { reviewRound: 1, comment: 'x', reason }], ['comments', { comment: 'x', reason }],
    ];
    for (const [action, body] of calls) {
      for (const who of ['admin', 'support', 'security', 'none']) await http().post(`${d.path}/${action}`).set(as(who)).send(body).expect(403);
      await http().post(`${d.path}/${action}`).set(her).send(body).expect(401);
      await http().post(`${d.path}/${action}`).send(body).expect(401);
    }
    await http().get(`${d.path}/reviews`).set(as('admin')).expect(200);
    for (const who of ['support', 'security', 'none']) await http().get(`${d.path}/reviews`).set(as(who)).expect(403);
    await http().get(`${d.path}/reviews`).set(her).expect(401);
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
  });

  it('checks the clinical reviewer role itself, not only the permission (R-34)', async () => {
    const d = await draft();
    await submit(d).expect(200);
    const principal = { staffId: staff.get('admin')!.staffId, roles: [StaffRole.ADMIN] } as never;
    const service = app.get(ContentReviewService);
    const dto = { reviewRound: 1, nextReviewDueOn: DUE, comment: 'x', reason };
    for (const call of [() => service.approve(principal, d.item, d.version, dto), () => service.requestChanges(principal, d.item, d.version, dto), () => service.comment(principal, d.item, d.version, dto)]) {
      await expect(async () => call()).rejects.toMatchObject({ response: { error: 'CONTENT_REVIEW_ROLE_REQUIRED' } });
    }
    expect(await reviews(d)).toEqual([]);
    // the service refuses before looking anything up, independently of the database rule
    await expect(async () => service.approve(principal, d.item, 'no-such-version', dto)).rejects.toMatchObject({ response: { error: 'CONTENT_REVIEW_ROLE_REQUIRED' } });
    await expect(async () => service.comment(principal, d.item, 'no-such-version', dto)).rejects.toMatchObject({ response: { error: 'CONTENT_REVIEW_ROLE_REQUIRED' } });
    await expect(async () => service.requestChanges(principal, d.item, 'no-such-version', dto)).rejects.toMatchObject({ response: { error: 'CONTENT_REVIEW_ROLE_REQUIRED' } });
  });

  it('an approval waiting behind a resubmission does not approve the text its reviewer never read', async () => {
    const d = await draft();
    await submit(d).expect(200);
    let waiting: Promise<request.Response> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.contentVersion.update({ where: { id: d.version }, data: { status: 'DRAFT' } });
      await tx.contentVersion.update({ where: { id: d.version }, data: { title: 'Changed while being approved' } });
      await tx.contentVersion.update({ where: { id: d.version }, data: { status: 'IN_REVIEW' } });
      // the reviewer, who read round 1, presses approve now
      waiting = approve(d).then((response) => response);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }, { timeout: 20_000 });
    const response = await waiting!;
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('CONTENT_REVIEW_STALE');
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
  }, 60_000);

  it('takes no comment on a retired version', async () => {
    const d = await draft();
    await submit(d).expect(200);
    await approve(d).expect(200);
    // retiring has no route until stage B
    await prisma.contentVersion.update({ where: { id: d.version }, data: { status: 'RETIRED', retiredAt: new Date() } });
    expect((await comment(d).expect(409)).body.error).toBe('CONTENT_VERSION_RETIRED');
    expect(await reviews(d)).toHaveLength(1);
  });

  it('keeps no audit entry for a change that fails as it is committed (TD-71)', async () => {
    const d = await draft();
    await submit(d).expect(200);
    const before = (await audits(d)).length;
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m32_fail_commit"() RETURNS trigger AS $$
      BEGIN
        IF NEW."contentVersionId" = TG_ARGV[0] THEN RAISE EXCEPTION 'injected commit failure'; END IF;
        RETURN NULL;
      END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER "m32_fail_commit" AFTER INSERT ON "ContentReview" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "m32_fail_commit"('${d.version}')`);
    try {
      for (const call of [approve(d), changes(d), comment(d)]) expect((await call).status).toBeGreaterThanOrEqual(500);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER "m32_fail_commit" ON "ContentReview"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION "m32_fail_commit"()`);
    }
    expect(await audits(d)).toHaveLength(before);
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
  });

  it('refuses an approval the database cannot allow, leaving no record behind', async () => {
    const d = await draft(false);
    await submit(d).expect(200);
    expect((await approve(d).expect(409)).body.error).toBe('CONTENT_VERSION_NEEDS_EVIDENCE');
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
    await changes(d).expect(200);
  });

  it('refuses a past review date, an empty comment, a missing round and a version of another item', async () => {
    const d = await draft();
    await submit(d).expect(200);
    expect((await approve(d, 'reviewer', { nextReviewDueOn: '2020-01-01' }).expect(400)).body.error).toBe('CONTENT_REVIEW_DATE_INVALID');
    await approve(d, 'reviewer', { nextReviewDueOn: '2027-02-31x' }).expect(400);
    // a day that does not exist is refused, not moved to the next month
    for (const nextReviewDueOn of ['2027-02-31', '2027-04-31', '2027-13-01']) {
      expect((await approve(d, 'reviewer', { nextReviewDueOn }).expect(400)).body.error).toBe('CONTENT_REVIEW_DATE_INVALID');
    }
    await approve(d, 'reviewer', { reviewRound: undefined }).expect(400);
    await approve(d, 'reviewer', { reviewerId: staff.get('second')!.staffId }).expect(400);
    await changes(d, 'reviewer', { comment: '   ' }).expect(400);
    await changes(d, 'reviewer', { comment: undefined }).expect(400);
    await comment(d, 'reviewer', '  ').expect(400);
    await comment(d, 'reviewer', 'x'.repeat(2001)).expect(400);
    const other = await draft();
    await http().post(`${BASE}/content/${other.item}/versions/${d.version}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason }).expect(404);
    await http().get(`${BASE}/content/${other.item}/versions/${d.version}/reviews`).set(as('reviewer')).expect(404);
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
  });

  it('two reviewers deciding at once leave exactly one decision', async () => {
    for (let round = 0; round < 5; round += 1) {
      const d = await draft();
      await submit(d).expect(200);
      const results = await Promise.all([approve(d, 'reviewer'), approve(d, 'second'), changes(d, 'reviewer')]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(2);
      expect(await reviews(d)).toHaveLength(1);
    }
  }, 60_000);

  it('does nothing at all when the audit entry cannot be written', async () => {
    const d = await draft();
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m32_fail_audit"() RETURNS trigger AS $$
      BEGIN
        IF NEW."resourceId" = TG_ARGV[0] THEN RAISE EXCEPTION 'injected audit failure'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    const failing = async (call: () => request.Test) => {
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "m32_fail_audit" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m32_fail_audit"('${d.version}')`);
      await call().expect(500);
      await prisma.$executeRawUnsafe(`DROP TRIGGER "m32_fail_audit" ON "AuditEvent"`);
    };
    await failing(() => submit(d));
    expect((await row(d)).status).toBe('DRAFT');
    await submit(d).expect(200);
    await failing(() => approve(d));
    await failing(() => changes(d));
    await failing(() => comment(d));
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await reviews(d)).toEqual([]);
  });
});
