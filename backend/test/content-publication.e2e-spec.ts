import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONTENT_PUBLISHING_SETTING, ContentPublicationService } from '../src/modules/governance/content-publication.service.js';
import { ContentRuleLinks } from '../src/modules/governance/rules/content-rule-links.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M3.2 stage B (GOV-010, GOV-035, GOV-041; D4 to D8; R-35): publishing, retiring, flags and rule citations. Nothing is
 * served to a patient. All content, sources and rules are synthetic.
 */
describe('content publication (e2e, M3.2 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const saved = process.env[CONTENT_PUBLISHING_SETTING];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer(staff.get(name)!.token);
  const BASE = '/staff/governance';
  const reason = 'M3.2 e2e synthetic change';
  const DUE = '2027-12-08';
  const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability', nextAssessmentDue: DUE };

  const source = async () =>
    (await http().post(`${BASE}/evidence-sources`).set(as('author')).send({ type: 'CLINICAL_GUIDELINE', title: `Synthetic guideline ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason, assessment }).expect(201)).body.id as string;
  const draft = async (over: Record<string, unknown> = {}) => {
    const sourceId = await source();
    const body = (await http().post(`${BASE}/content`).set(as('author')).send({
      key: `e2e-${randomUUID()}`, contentClass: 'GENERAL_EDUCATION', healthDomain: 'general-womens-health', specialty: 'general-practice',
      title: 'Synthetic title', body: 'Synthetic body', evidenceSourceIds: [sourceId], reason, ...over,
    }).expect(201)).body;
    return { item: body.id as string, version: body.versions[0].id as string, sourceId, path: `${BASE}/content/${body.id}/versions/${body.versions[0].id}` };
  };
  type Draft = Awaited<ReturnType<typeof draft>>;
  const approveIt = async (d: Draft) => {
    await http().post(`${d.path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${d.path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason }).expect(200);
    return d;
  };
  const approved = async () => approveIt(await draft());
  const publish = (d: Draft, who = 'reviewer') => http().post(`${d.path}/publish`).set(as(who)).send({ reason });
  const retire = (d: Draft, who = 'reviewer') => http().post(`${d.path}/retire`).set(as(who)).send({ reason });
  const row = (d: Draft) => prisma.contentVersion.findUniqueOrThrow({ where: { id: d.version } });
  const listed = async (d: Draft) => ((await http().get(`${BASE}/content/published`).set(as('admin')).expect(200)).body as Array<{ versionId: string; flags: string[]; servable: boolean }>).find((v) => v.versionId === d.version);
  const published = async () => {
    const d = await approved();
    await publish(d).expect(200);
    return d;
  };

  /** A new version of the same item by the same author, citing the same source. */
  const successor = async (d: Draft): Promise<Draft> => {
    const body = (await http().post(`${BASE}/content/${d.item}/versions`).set(as('author')).send({ title: 'Synthetic title 2', body: 'Synthetic body 2', evidenceSourceIds: [d.sourceId], reason }).expect(201)).body;
    return { ...d, version: body.id as string, path: `${BASE}/content/${d.item}/versions/${body.id}` };
  };

  const rule = async () => {
    const key = `e2e-rule-${randomUUID()}`;
    const definition = {
      healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic', requiredInputs: ['synthetic.input'], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', evidenceSourceIds: [await source()],
    };
    const created = (await http().post(`${BASE}/rules`).set(as('author')).send({ key, kind: 'CALCULATION_METHOD', ...definition, reason }).expect(201)).body;
    const approveVersion = async (versionId: string) => {
      await http().post(`${BASE}/rules/${created.id}/versions/${versionId}/submit`).set(as('author')).send({ reason }).expect(200);
      await http().post(`${BASE}/rules/${created.id}/versions/${versionId}/approve`).set(as('reviewer')).send({ nextReviewDueOn: DUE, reason }).expect(200);
    };
    return {
      key, id: created.id as string, first: created.versions[0].id as string, approveVersion,
      next: async () => (await http().post(`${BASE}/rules/${created.id}/versions`).set(as('author')).send({ ...definition, reason }).expect(201)).body.id as string,
    };
  };
  const cite = (d: Draft, rules: Array<{ key: string; version: number }>, who = 'author') => http().put(`${d.path}/rules`).set(as(who)).send({ rules, reason });

  beforeAll(async () => {
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const [name, roles] of [
      ['author', [StaffRole.CLINICAL_REVIEWER]], ['reviewer', [StaffRole.CLINICAL_REVIEWER]], ['third', [StaffRole.CLINICAL_REVIEWER]],
      ['admin', [StaffRole.ADMIN]], ['support', [StaffRole.SUPPORT]], ['none', []],
    ] as Array<[string, StaffRole[]]>) {
      staff.set(name, await createStaff(app, prisma, roles, `m32b-${name}`));
    }
  }, 180_000);

  afterAll(async () => {
    if (saved === undefined) delete process.env[CONTENT_PUBLISHING_SETTING];
    else process.env[CONTENT_PUBLISHING_SETTING] = saved;
    await removeTestStaff(prisma);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('is switched off unless the setting says enabled; retiring still works', async () => {
    const d = await approved();
    const other = await published();
    for (const value of [undefined, '', 'true', 'ENABLED', 'disabled']) {
      if (value === undefined) delete process.env[CONTENT_PUBLISHING_SETTING];
      else process.env[CONTENT_PUBLISHING_SETTING] = value;
      expect((await publish(d).expect(409)).body.error).toBe('CONTENT_PUBLISHING_DISABLED');
    }
    expect((await row(d)).status).toBe('APPROVED');
    await retire(other).expect(200);
    process.env[CONTENT_PUBLISHING_SETTING] = 'enabled';
    await publish(d).expect(200);
  }, 60_000);

  it('publishes an approved version and records who; the author cannot, the reviewer or another can', async () => {
    const d = await draft();
    expect((await publish(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    await approveIt(d);
    expect((await publish(d, 'author').expect(403)).body.error).toBe('CONTENT_PUBLISHER_IS_AUTHOR');
    const body = (await publish(d, 'third').expect(200)).body;
    // nothing past approved can be published again, not even a draft or one in review
    const inReview = await draft();
    await http().post(`${inReview.path}/submit`).set(as('author')).send({ reason }).expect(200);
    expect((await publish(inReview).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    expect(body).toMatchObject({ status: 'PUBLISHED', publishedById: staff.get('third')!.staffId, reviewerId: staff.get('reviewer')!.staffId });
    expect((await publish(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    expect(await listed(d)).toMatchObject({ flags: [], servable: true });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { resourceId: d.version }, orderBy: { occurredAt: 'desc' } });
    expect(event.metadata).toEqual({ operation: 'content_version_published', reason, contentItemId: d.item });
  });

  it('a new publication retires the one before it, and says so (D8)', async () => {
    const first = await published();
    const second = await approveIt(await successor(first));
    await publish(second).expect(200);
    expect(await row(first)).toMatchObject({ status: 'RETIRED', retiredById: staff.get('reviewer')!.staffId, retiredReason: 'Replaced by version 2' });
    expect(await listed(first)).toBeUndefined();
    expect(await listed(second)).toBeDefined();
    const replaced = await prisma.auditEvent.findFirstOrThrow({ where: { resourceId: first.version }, orderBy: { occurredAt: 'desc' } });
    expect(replaced.metadata).toEqual({ operation: 'content_version_replaced', reason, contentItemId: first.item, replacedBy: second.version });
    expect((await publish(first).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
  });

  it('two publications of one item at once leave one published', async () => {
    for (let round = 0; round < 4; round += 1) {
      const first = await approved();
      const second = await approveIt(await successor(first));
      const [older, newer] = await Promise.all([publish(first), publish(second)]);
      expect(newer.status).toBe(200);
      expect([200, 409]).toContain(older.status);
      const versions = await prisma.contentVersion.findMany({ where: { contentItemId: first.item }, orderBy: { number: 'asc' } });
      expect(versions.map((v) => v.status)).toEqual([older.status === 200 ? 'RETIRED' : 'APPROVED', 'PUBLISHED']);
    }
  }, 60_000);

  it('never publishes an older version over a newer one, even after the newer was retired (G2)', async () => {
    const first = await approved();
    const second = await approveIt(await successor(first));
    await publish(second).expect(200);
    expect((await publish(first).expect(409)).body.error).toBe('CONTENT_VERSION_SUPERSEDED');
    await retire(second).expect(200);
    expect((await publish(first).expect(409)).body.error).toBe('CONTENT_VERSION_SUPERSEDED');
    expect((await row(first)).status).toBe('APPROVED');
    // a new version is the way
    const third = await approveIt(await successor(first));
    await publish(third).expect(200);
  });

  it('does not publish a version whose cited rule was retired, so the served version stays', async () => {
    const first = await published();
    const r = await rule();
    await r.approveVersion(r.first);
    const second = await successor(first);
    await cite(second, [{ key: r.key, version: 1 }]).expect(200);
    await approveIt(second);
    await http().post(`${BASE}/rules/${r.id}/versions/${r.first}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    expect((await publish(second).expect(409)).body.error).toBe('CONTENT_RULE_RETIRED');
    expect((await row(first)).status).toBe('PUBLISHED');
    expect((await row(second)).status).toBe('APPROVED');
    expect(await listed(first)).toMatchObject({ servable: true });
  }, 60_000);

  it('answers with a named refusal, not a server error, when the database refuses as the change is saved', async () => {
    // two sources, so that only the rule checked at commit can refuse once one of them is retired
    const d = await approveIt(await draft({ evidenceSourceIds: [await source(), await source()] }));
    d.sourceId = (await prisma.contentVersionEvidence.findFirstOrThrow({ where: { contentVersionId: d.version } })).evidenceSourceId;
    // the source is retired between the service's own check and the commit
    const check = vi.spyOn(app.get(ContentRuleLinks), 'anyRetired').mockImplementationOnce(async () => {
      await prisma.evidenceSource.update({ where: { id: d.sourceId }, data: { status: 'RETIRED', retiredAt: new Date(), retiredById: staff.get('reviewer')!.staffId, retiredReason: 'Synthetic race' } });
      return false;
    });
    const response = await publish(d);
    check.mockRestore();
    expect(response.status).toBe(409);
    expect(response.body.error).toBe('CONTENT_SOURCE_RETIRED');
    expect((await row(d)).status).toBe('APPROVED');
  });

  it('retires an approved or published version with a reason, once', async () => {
    const d = await draft();
    expect((await retire(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    await approveIt(d);
    expect((await retire(d, 'author').expect(200)).body).toMatchObject({ status: 'RETIRED', retiredById: staff.get('author')!.staffId, retiredReason: reason });
    expect((await retire(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
    expect((await publish(d).expect(409)).body.error).toBe('CONTENT_VERSION_INVALID_TRANSITION');
  });

  it('is for clinical reviewers; others are refused', async () => {
    const d = await approved();
    const patient = await createVerifiedAccount(app, prisma);
    users.push(patient.userId);
    const her = { Authorization: `Bearer ${(await login(app, patient)).accessToken}` };
    for (const call of [() => publish(d), () => retire(d)]) {
      for (const who of ['admin', 'support', 'none']) await call().set(as(who)).expect(403);
      await call().set(her).expect(401);
    }
    await http().put(`${d.path}/rules`).set(as('admin')).send({ rules: [], reason }).expect(403);
    await http().get(`${BASE}/content/published`).set(as('support')).expect(403);
    await http().get(`${BASE}/content/published`).set(her).expect(401);
    const principal = { staffId: staff.get('admin')!.staffId, roles: [StaffRole.ADMIN] } as never;
    const service = app.get(ContentPublicationService);
    for (const call of [() => service.publish(principal, d.item, 'no-such-version', reason), () => service.retire(principal, d.item, 'no-such-version', reason)]) {
      await expect(async () => call()).rejects.toMatchObject({ response: { error: 'CONTENT_REVIEW_ROLE_REQUIRED' } });
    }
    expect((await row(d)).status).toBe('APPROVED');
  });

  it('withdraws content whose source is retired, and only flags lapsed or changed sources and an overdue review (D6, D7)', async () => {
    const gone = await published();
    await http().post(`${BASE}/evidence-sources/${gone.sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    expect(await listed(gone)).toMatchObject({ flags: ['SOURCE_RETIRED'], servable: false });

    const changed = await published();
    await http().patch(`${BASE}/evidence-sources/${changed.sourceId}`).set(as('reviewer')).send({ title: 'A different title', reason }).expect(200);
    expect(await listed(changed)).toMatchObject({ flags: ['SOURCE_CHANGED_SINCE_REVIEW'], servable: true });

    const lapsed = await published();
    await prisma.evidenceSource.update({ where: { id: lapsed.sourceId }, data: { nextAssessmentDue: new Date('2020-01-01') } });
    expect(await listed(lapsed)).toMatchObject({ flags: ['SOURCE_ASSESSMENT_LAPSED'], servable: true });

    const overdue = await published();
    await prisma.contentVersion.update({ where: { id: overdue.version }, data: { lastReviewedOn: new Date('2020-01-01'), nextReviewDueOn: new Date('2020-02-01') } });
    expect(await listed(overdue)).toMatchObject({ flags: ['REVIEW_OVERDUE'], servable: true });

    const late = await approved();
    await http().post(`${BASE}/evidence-sources/${late.sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    expect((await publish(late).expect(409)).body.error).toBe('CONTENT_SOURCE_RETIRED');
  }, 60_000);

  it('cites approved rules, records them at approval and reports content on an older version (GOV-035)', async () => {
    const r = await rule();
    const d = await draft();
    expect((await cite(d, [{ key: r.key, version: 1 }]).expect(409)).body.error).toBe('CONTENT_RULE_NOT_APPROVED');
    await r.approveVersion(r.first);
    expect((await cite(d, [{ key: r.key, version: 1 }], 'reviewer').expect(403)).body.error).toBe('CONTENT_DRAFT_AUTHOR_ONLY');
    expect((await cite(d, [{ key: r.key, version: 2 }]).expect(409)).body.error).toBe('CONTENT_RULE_NOT_APPROVED');
    const cited = (await cite(d, [{ key: r.key, version: 1 }, { key: r.key, version: 1 }]).expect(200)).body;
    expect(cited.rules).toEqual([{ key: r.key, version: 1 }]);
    // the list is replaced, not added to
    expect((await cite(d, []).expect(200)).body.rules).toEqual([]);
    expect((await cite(d, [{ key: r.key, version: 1 }]).expect(200)).body.rules).toEqual([{ key: r.key, version: 1 }]);
    const usage = () => prisma.ruleUsage.findMany({ where: { consumerType: 'CONTENT_VERSION', consumerRef: d.version } });
    expect(await usage()).toEqual([]);
    await approveIt(d);
    expect(await usage()).toHaveLength(1);
    expect((await cite(d, []).expect(409)).body.error).toBe('CONTENT_VERSION_NOT_DRAFT');
    await publish(d).expect(200);
    expect(await listed(d)).toMatchObject({ flags: [], servable: true });

    const second = await r.next();
    await r.approveVersion(second);
    const affected = (await http().get(`${BASE}/rules/${r.id}/versions/${second}/affected`).set(as('reviewer')).expect(200)).body;
    expect(affected.pinned).toEqual([expect.objectContaining({ version: 1, consumerType: 'CONTENT_VERSION', consumerRef: d.version })]);
    expect(await listed(d)).toMatchObject({ flags: ['RULE_SUPERSEDED'], servable: true });
    await http().post(`${BASE}/rules/${r.id}/versions/${r.first}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    expect(await listed(d)).toMatchObject({ flags: ['RULE_RETIRED', 'RULE_SUPERSEDED'], servable: false });
  }, 60_000);

  it('does not approve content whose cited rule has been retired meanwhile', async () => {
    const r = await rule();
    await r.approveVersion(r.first);
    const d = await draft();
    await cite(d, [{ key: r.key, version: 1 }]).expect(200);
    await http().post(`${d.path}/submit`).set(as('author')).send({ reason }).expect(200);
    await http().post(`${BASE}/rules/${r.id}/versions/${r.first}/retire`).set(as('reviewer')).send({ reason }).expect(200);
    expect((await http().post(`${d.path}/approve`).set(as('reviewer')).send({ reviewRound: 1, nextReviewDueOn: DUE, reason }).expect(409)).body.error).toBe('CONTENT_RULE_NOT_APPROVED');
    expect((await row(d)).status).toBe('IN_REVIEW');
    expect(await prisma.ruleUsage.count({ where: { consumerRef: d.version } })).toBe(0);
  });
});
