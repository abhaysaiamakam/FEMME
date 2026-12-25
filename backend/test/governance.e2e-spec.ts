import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M3.1 stage B (GOV-020, GOV-021, GOV-022): the staff-only registry API.
 * Everything is synthetic; nothing is seeded, nothing reaches a patient.
 */
describe('Governance registries API (e2e, M3.1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer((staff.get(name) as TestStaff).token);
  const BASE = '/staff/governance';
  const reason = 'M3.1 e2e synthetic fixture change';
  const slug = () => `e2e-${randomUUID().toLowerCase()}`;

  const sourceBody = (extra: Record<string, unknown> = {}) => ({
    type: 'CLINICAL_GUIDELINE',
    title: `Synthetic guideline ${randomUUID()}`,
    publisher: 'Synthetic Publisher',
    publicationYear: 2024,
    reason,
    ...extra,
  });
  const assessment = { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic applicability note', nextAssessmentDue: '2027-12-06' };

  async function newSource(who = 'reviewer', extra: Record<string, unknown> = {}) {
    const response = await http().post(`${BASE}/evidence-sources`).set(as(who)).send(sourceBody(extra)).expect(201);
    return response.body as { id: string };
  }

  const contentBody = (extra: Record<string, unknown> = {}) => ({
    key: slug(),
    contentClass: 'GENERAL_EDUCATION',
    healthDomain: 'general-womens-health',
    specialty: 'general-practice',
    title: 'Synthetic title',
    body: `SENTINEL-BODY-${randomUUID()}`,
    reason,
    ...extra,
  });

  async function newContent(who = 'reviewer', extra: Record<string, unknown> = {}) {
    const response = await http().post(`${BASE}/content`).set(as(who)).send(contentBody(extra)).expect(201);
    return response.body as { id: string; versions: Array<{ id: string; number: number; status: string; bodySha256: string }> };
  }

  async function failAuditFor(resourceType: string) {
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m31_fail_audit"() RETURNS trigger AS $$
      BEGIN
        IF NEW."resourceType" = TG_ARGV[0] THEN RAISE EXCEPTION 'injected audit failure'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER "m31_fail_audit" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m31_fail_audit"('${resourceType}')`,
    );
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff.set('reviewer', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'gov-reviewer'));
    staff.set('reviewer2', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'gov-reviewer2'));
    staff.set('admin', await createStaff(app, prisma, [StaffRole.ADMIN], 'gov-admin'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'gov-support'));
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'gov-security'));
    staff.set('moderator', await createStaff(app, prisma, [StaffRole.MODERATOR], 'gov-moderator'));
    staff.set('verifier', await createStaff(app, prisma, [StaffRole.VERIFIER], 'gov-verifier'));
    staff.set('none', await createStaff(app, prisma, [], 'gov-none'));
  }, 180_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m31_fail_audit" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m31_fail_audit"()`);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: { in: users } } });
      }
    } finally {
      await app?.close();
    }
  });

  describe('access', () => {
    it('refuses an unauthenticated caller and a patient token on every governance route', async () => {
      const patient = await createVerifiedAccount(app, prisma);
      users.push(patient.userId);
      const patientToken = (await login(app, patient)).accessToken;
      const routes: Array<[string, string]> = [
        ['get', `${BASE}/evidence-sources`],
        ['get', `${BASE}/evidence-sources/x`],
        ['post', `${BASE}/evidence-sources`],
        ['patch', `${BASE}/evidence-sources/x`],
        ['post', `${BASE}/evidence-sources/x/retire`],
        ['get', `${BASE}/content`],
        ['get', `${BASE}/content/lists`],
        ['get', `${BASE}/content/x`],
        ['post', `${BASE}/content`],
        ['post', `${BASE}/content/x/versions`],
        ['put', `${BASE}/content/x/versions/y`],
      ];
      for (const [method, path] of routes) {
        await http()[method as 'get'](path).send({}).expect(401);
        await http()[method as 'get'](path).set(staffBearer(patientToken)).send({}).expect(401);
      }
    });

    it('lets only clinical reviewers write, lets administrators read, and gives every other role nothing', async () => {
      const source = await newSource();
      const item = await newContent();
      for (const role of ['admin', 'reviewer']) {
        await http().get(`${BASE}/evidence-sources`).set(as(role)).expect(200);
        await http().get(`${BASE}/evidence-sources/${source.id}`).set(as(role)).expect(200);
        await http().get(`${BASE}/content`).set(as(role)).expect(200);
        await http().get(`${BASE}/content/${item.id}`).set(as(role)).expect(200);
        await http().get(`${BASE}/content/lists`).set(as(role)).expect(200);
      }
      for (const role of ['support', 'security', 'moderator', 'verifier', 'none']) {
        await http().get(`${BASE}/evidence-sources`).set(as(role)).expect(403);
        await http().get(`${BASE}/content`).set(as(role)).expect(403);
        await http().get(`${BASE}/content/${item.id}`).set(as(role)).expect(403);
      }
      for (const role of ['admin', 'support', 'security', 'moderator', 'verifier', 'none']) {
        await http().post(`${BASE}/evidence-sources`).set(as(role)).send(sourceBody()).expect(403);
        await http().patch(`${BASE}/evidence-sources/${source.id}`).set(as(role)).send({ title: 'x', reason }).expect(403);
        await http().post(`${BASE}/evidence-sources/${source.id}/retire`).set(as(role)).send({ reason }).expect(403);
        await http().post(`${BASE}/content`).set(as(role)).send(contentBody()).expect(403);
        await http().post(`${BASE}/content/${item.id}/versions`).set(as(role)).send({ title: 'x', body: 'y', reason }).expect(403);
        const put = await http().put(`${BASE}/content/${item.id}/versions/${item.versions[0].id}`).set(as(role)).send({ title: 'x', body: 'y', reason }).expect(403);
        // Refused by the permission, not by the later author-only rule.
        expect(put.body.error).not.toBe('CONTENT_DRAFT_AUTHOR_ONLY');
      }
    });

    it('gives staff no way into the patient content route, and has no route to delete an item', async () => {
      const item = await newContent();
      const version = item.versions[0].id;
      // submit, approve, publish and retire arrived with M3.2 (content-review and content-publication e2e)
      for (const action of ['review', 'unpublish']) {
        await http().post(`${BASE}/content/${item.id}/versions/${version}/${action}`).set(as('reviewer')).send({ reason }).expect(404);
      }
      await http().delete(`${BASE}/content/${item.id}`).set(as('reviewer')).expect(404);
      // the patient route exists since M3.2 stage C (off by default); a staff token never opens it
      await http().get('/content').set(as('reviewer')).expect(401);
    });

    it('refuses a language code longer than its column, instead of failing', async () => {
      for (const language of ['abc-defgh', 'en-Abcdefgh']) await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ language })).expect(400);
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ language: 'abc-defg' })).expect(201);
    });

    it('starts empty and the governed lists are the confirmed D4 keys', async () => {
      const response = await http().get(`${BASE}/content/lists`).set(as('reviewer')).expect(200);
      expect(response.body.healthDomains.map((d: { key: string }) => d.key)).toEqual([
        'cycle-and-reproductive-health', 'fertility', 'pregnancy', 'postpartum', 'perimenopause-menopause', 'pcos',
        'thyroid', 'migraine', 'endometriosis', 'adenomyosis', 'pmdd', 'general-womens-health',
      ]);
      expect(response.body.specialties.map((s: { key: string }) => s.key)).toEqual([
        'gynaecology', 'obstetrics', 'endocrinology', 'neurology', 'general-practice', 'clinical-pharmacy',
      ]);
    });
  });

  describe('evidence sources (GOV-021)', () => {
    it('registers an unassessed source, assesses it, reassesses it and retires it with a reason', async () => {
      const created = await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ publishedOn: '2024-05-01' })).expect(201);
      expect(created.body).toMatchObject({ status: 'ACTIVE', reliability: 'NOT_ASSESSED', relevance: 'NOT_ASSESSED', assessedById: null });
      expect(created.body.createdById).toBe(staff.get('reviewer')?.staffId);

      const assessed = await http().patch(`${BASE}/evidence-sources/${created.body.id}`).set(as('reviewer2')).send({ assessment, reason }).expect(200);
      expect(assessed.body).toMatchObject({ reliability: 'HIGH', relevance: 'MODERATE', assessedById: staff.get('reviewer2')?.staffId });
      expect(assessed.body.assessedAt).toBeTruthy();

      const reassessed = await http()
        .patch(`${BASE}/evidence-sources/${created.body.id}`)
        .set(as('reviewer'))
        .send({ assessment: { ...assessment, reliability: 'LOW' }, reason })
        .expect(200);
      expect(reassessed.body.reliability).toBe('LOW');

      const retired = await http().post(`${BASE}/evidence-sources/${created.body.id}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      expect(retired.body).toMatchObject({ status: 'RETIRED', retiredById: staff.get('reviewer')?.staffId, retiredReason: reason });

      await http().patch(`${BASE}/evidence-sources/${created.body.id}`).set(as('reviewer')).send({ title: 'x', reason }).expect(409).expect((r) => expect(r.body.error).toBe('EVIDENCE_SOURCE_RETIRED'));
      await http().post(`${BASE}/evidence-sources/${created.body.id}/retire`).set(as('reviewer')).send({ reason }).expect(409);
    });

    it('creates an assessed source in one step and filters the list', async () => {
      const source = await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ type: 'GOVERNMENT_AUTHORITY', assessment })).expect(201);
      expect(source.body.reliability).toBe('HIGH');
      const listed = await http().get(`${BASE}/evidence-sources?type=GOVERNMENT_AUTHORITY&status=ACTIVE`).set(as('admin')).expect(200);
      expect(listed.body.some((row: { id: string }) => row.id === source.body.id)).toBe(true);
      expect(listed.body.every((row: { type: string }) => row.type === 'GOVERNMENT_AUTHORITY')).toBe(true);
    });

    it('refuses invalid input: no reason, a short reason, a partial assessment, an unknown type, extra fields', async () => {
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send({ ...sourceBody(), reason: undefined }).expect(400);
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ reason: 'short' })).expect(400);
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ assessment: { reliability: 'HIGH' } })).expect(400);
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ type: 'BLOG' })).expect(400);
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ createdById: 'someone-else' })).expect(400);
      await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ publicationYear: 1500 })).expect(400);
    });

    it('returns 404 for an unknown source', async () => {
      await http().get(`${BASE}/evidence-sources/nonexistent000000000000`).set(as('reviewer')).expect(404);
      await http().patch(`${BASE}/evidence-sources/nonexistent000000000000`).set(as('reviewer')).send({ title: 'x', reason }).expect(404);
      await http().post(`${BASE}/evidence-sources/nonexistent000000000000/retire`).set(as('reviewer')).send({ reason }).expect(404);
    });
  });

  describe('content drafts (GOV-020, GOV-022)', () => {
    it('creates an item with a hashed DRAFT version 1 authored by the caller', async () => {
      const body = `SENTINEL-BODY-${randomUUID()}`;
      const source = await newSource();
      const item = await newContent('reviewer', { body, evidenceSourceIds: [source.id] });
      expect(item.versions).toHaveLength(1);
      const [version] = item.versions as Array<Record<string, unknown>>;
      expect(version).toMatchObject({ number: 1, status: 'DRAFT', authorId: staff.get('reviewer')?.staffId, reviewerId: null, publishedAt: null });
      const { createHash } = await import('node:crypto');
      expect(version.bodySha256).toBe(createHash('sha256').update(body, 'utf8').digest('hex'));
      expect(version.evidence).toEqual([{ evidenceSourceId: source.id }]);
    });

    it('accepts every content class as a draft, including a clinical conclusion (D2 blocks only publishing)', async () => {
      for (const contentClass of ['GENERAL_EDUCATION', 'VALIDATED_CALCULATION', 'ANALYTICAL_OBSERVATION', 'CLINICAL_CONCLUSION']) {
        const item = await newContent('reviewer', { contentClass });
        expect(item.versions[0].status).toBe('DRAFT');
      }
    });

    it('refuses an unknown health domain or specialty, a duplicate key and a malformed key', async () => {
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ healthDomain: 'cardiology' })).expect(400);
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ specialty: 'surgery' })).expect(400);
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ key: 'Not A Key' })).expect(400);
      const key = slug();
      await newContent('reviewer', { key });
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ key })).expect(409).expect((r) => expect(r.body.error).toBe('GOVERNANCE_ALREADY_EXISTS'));
    });

    it('numbers new drafts in sequence, even when two are created at once', async () => {
      const item = await newContent();
      const results = await Promise.all(
        [1, 2, 3].map(() => http().post(`${BASE}/content/${item.id}/versions`).set(as('reviewer2')).send({ title: 'Next', body: `b-${randomUUID()}`, reason })),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(results.map((r) => r.body.number as number).sort((a, b) => a - b)).toEqual([2, 3, 4]);
      expect(results.every((r) => r.body.authorId === staff.get('reviewer2')?.staffId)).toBe(true);
      await http().post(`${BASE}/content/nonexistent000000000000/versions`).set(as('reviewer')).send({ title: 'x', body: 'y', reason }).expect(404);
    });

    it('lets only the author edit a draft, replaces its citations and recomputes the hash', async () => {
      const s1 = await newSource();
      const s2 = await newSource();
      const item = await newContent('reviewer', { evidenceSourceIds: [s1.id] });
      const versionId = item.versions[0].id;
      const path = `${BASE}/content/${item.id}/versions/${versionId}`;

      await http().put(path).set(as('reviewer2')).send({ title: 'Hijack', body: 'other', reason }).expect(403).expect((r) => expect(r.body.error).toBe('CONTENT_DRAFT_AUTHOR_ONLY'));

      const edited = await http().put(path).set(as('reviewer')).send({ title: 'Edited', body: 'Edited body', evidenceSourceIds: [s2.id], reason }).expect(200);
      expect(edited.body).toMatchObject({ title: 'Edited', body: 'Edited body', status: 'DRAFT' });
      expect(edited.body.evidence).toEqual([{ evidenceSourceId: s2.id }]);
      const { createHash } = await import('node:crypto');
      expect(edited.body.bodySha256).toBe(createHash('sha256').update('Edited body', 'utf8').digest('hex'));

      const cleared = await http().put(path).set(as('reviewer')).send({ title: 'Edited', body: 'Edited body', reason }).expect(200);
      expect(cleared.body.evidence).toEqual([]);
    });

    it('refuses to edit a version that is not a DRAFT, and a version of another item', async () => {
      const item = await newContent();
      const other = await newContent();
      const versionId = item.versions[0].id;
      // M3.2 owns moving a version on; here the state is set directly for the test.
      await prisma.$executeRaw`
        UPDATE "ContentVersion" SET "status" = 'IN_REVIEW', "reviewerId" = ${staff.get('reviewer2')?.staffId} WHERE "id" = ${versionId}`;
      await http().put(`${BASE}/content/${item.id}/versions/${versionId}`).set(as('reviewer')).send({ title: 'x', body: 'y', reason }).expect(409)
        .expect((r) => expect(r.body.error).toBe('CONTENT_VERSION_NOT_DRAFT'));
      await http().put(`${BASE}/content/${other.id}/versions/${versionId}`).set(as('reviewer')).send({ title: 'x', body: 'y', reason }).expect(404);
    });

    it('refuses to cite an unknown or retired source with the same code and leaves nothing behind', async () => {
      const retiredSource = await newSource();
      await http().post(`${BASE}/evidence-sources/${retiredSource.id}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      const key = slug();
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ key, evidenceSourceIds: [retiredSource.id] })).expect(409)
        .expect((r) => expect(r.body.error).toBe('EVIDENCE_SOURCE_NOT_ACTIVE'));
      await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ key, evidenceSourceIds: ['nonexistent000000000000'] })).expect(409)
        // The database's citation guard treats an unknown source as not active, so existence is not revealed.
        .expect((r) => expect(r.body.error).toBe('EVIDENCE_SOURCE_NOT_ACTIVE'));
      expect(await prisma.contentItem.count({ where: { key } })).toBe(0);
    });

    it('filters the list by domain and class and returns versions in order', async () => {
      const item = await newContent('reviewer', { healthDomain: 'pcos', specialty: 'endocrinology', contentClass: 'VALIDATED_CALCULATION' });
      await http().post(`${BASE}/content/${item.id}/versions`).set(as('reviewer')).send({ title: 'v2', body: 'two', reason }).expect(201);
      const listed = await http().get(`${BASE}/content?healthDomain=pcos&contentClass=VALIDATED_CALCULATION`).set(as('admin')).expect(200);
      const found = listed.body.find((row: { id: string }) => row.id === item.id);
      expect(found.versions.map((v: { number: number }) => v.number)).toEqual([1, 2]);
      await http().get(`${BASE}/content?healthDomain=cardiology`).set(as('admin')).expect(400);
      await http().get(`${BASE}/content/nonexistent000000000000`).set(as('admin')).expect(404);
    });
  });

  describe('audit and atomicity', () => {
    const eventsFor = (resourceId: string) => prisma.auditEvent.findMany({ where: { resourceId }, orderBy: { occurredAt: 'asc' } });

    it('records the staff actor, operation and reason for every write, and never the body, title or source text', async () => {
      const body = `SENTINEL-BODY-${randomUUID()}`;
      const title = `SENTINEL-TITLE-${randomUUID()}`;
      const sourceTitle = `SENTINEL-SOURCE-${randomUUID()}`;
      const sourceResponse = await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ title: sourceTitle })).expect(201);
      const sourceId = sourceResponse.body.id as string;
      await http().patch(`${BASE}/evidence-sources/${sourceId}`).set(as('reviewer')).send({ assessment, reason }).expect(200);
      const item = await newContent('reviewer', { body, title, evidenceSourceIds: [sourceId] });
      const versionId = item.versions[0].id;
      const v2 = await http().post(`${BASE}/content/${item.id}/versions`).set(as('reviewer')).send({ title, body, reason }).expect(201);
      await http().put(`${BASE}/content/${item.id}/versions/${versionId}`).set(as('reviewer')).send({ title, body, reason }).expect(200);
      await http().post(`${BASE}/evidence-sources/${sourceId}/retire`).set(as('reviewer')).send({ reason }).expect(200);

      const events = [
        ...(await eventsFor(sourceId)),
        ...(await eventsFor(item.id)),
        ...(await eventsFor(versionId)),
        ...(await eventsFor(v2.body.id)),
      ];
      const operations = events.map((e) => (e.metadata as { operation: string }).operation).sort();
      expect(operations).toEqual(
        ['content_draft_edited', 'content_item_created', 'content_version_drafted', 'evidence_source_assessed', 'evidence_source_registered', 'evidence_source_retired'].sort(),
      );
      for (const event of events) {
        expect(event.staffActorId).toBe(staff.get('reviewer')?.staffId);
        expect(event.actorId).toBeNull();
        expect((event.metadata as { reason: string }).reason).toBe(reason);
        const serialised = JSON.stringify(event.metadata);
        expect(serialised).not.toContain(body);
        expect(serialised).not.toContain(title);
        expect(serialised).not.toContain(sourceTitle);
      }
    });

    it('rolls back an evidence-source write when its audit event fails', async () => {
      const title = `Atomic ${randomUUID()}`;
      await failAuditFor('EVIDENCE_SOURCE');
      const response = await http().post(`${BASE}/evidence-sources`).set(as('reviewer')).send(sourceBody({ title }));
      expect(response.status).toBe(500);
      expect(await prisma.evidenceSource.count({ where: { title } })).toBe(0);
    });

    it('rolls back an item, its first version and its citations when the audit event fails', async () => {
      const source = await newSource();
      const key = slug();
      await failAuditFor('CONTENT_ITEM');
      const response = await http().post(`${BASE}/content`).set(as('reviewer')).send(contentBody({ key, evidenceSourceIds: [source.id] }));
      expect(response.status).toBe(500);
      expect(await prisma.contentItem.count({ where: { key } })).toBe(0);
      expect(await prisma.contentVersionEvidence.count({ where: { evidenceSourceId: source.id } })).toBe(0);
    });

    it('rolls back a new version, and an edit and its citation changes, when the audit event fails', async () => {
      const source = await newSource();
      const item = await newContent('reviewer', { evidenceSourceIds: [source.id] });
      const versionId = item.versions[0].id;
      await failAuditFor('CONTENT_VERSION');
      expect((await http().post(`${BASE}/content/${item.id}/versions`).set(as('reviewer')).send({ title: 'n', body: 'n', reason })).status).toBe(500);
      expect(await prisma.contentVersion.count({ where: { contentItemId: item.id } })).toBe(1);
      expect((await http().put(`${BASE}/content/${item.id}/versions/${versionId}`).set(as('reviewer')).send({ title: 'changed', body: 'changed', reason })).status).toBe(500);
      const unchanged = await prisma.contentVersion.findUniqueOrThrow({ where: { id: versionId }, include: { evidence: true } });
      expect(unchanged.title).toBe('Synthetic title');
      expect(unchanged.evidence.map((e) => e.evidenceSourceId)).toEqual([source.id]);
    });

    it('rolls back a retirement and an assessment when the audit event fails', async () => {
      const source = await newSource();
      await failAuditFor('EVIDENCE_SOURCE');
      expect((await http().post(`${BASE}/evidence-sources/${source.id}/retire`).set(as('reviewer')).send({ reason })).status).toBe(500);
      expect((await http().patch(`${BASE}/evidence-sources/${source.id}`).set(as('reviewer')).send({ assessment, reason })).status).toBe(500);
      const row = await prisma.evidenceSource.findUniqueOrThrow({ where: { id: source.id } });
      expect(row).toMatchObject({ status: 'ACTIVE', reliability: 'NOT_ASSESSED', retiredAt: null });
    });
  });
});
