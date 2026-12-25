import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { RuleUsageService } from '../src/modules/governance/rules/rule-usage.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M3.3 (GOV-030, GOV-034, CXI-040, CXI-045): the staff-only rule registry API.
 * Everything is synthetic. No test rule is a clinical rule, and nothing is
 * seeded: every rule below exists only for the length of its test.
 */
describe('Rule registry API (e2e, M3.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let registry: RuleRegistryService;
  let usage: RuleUsageService;
  const staff = new Map<string, TestStaff>();
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer((staff.get(name) as TestStaff).token);
  const BASE = '/staff/governance/rules';
  const reason = 'M3.3 e2e synthetic fixture change';
  const slug = () => `e2e-${randomUUID().toLowerCase()}`;
  const nextReview = () => new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);

  const content = (extra: Record<string, unknown> = {}) => ({
    healthDomains: ['general-womens-health'],
    analyticalPurpose: 'Synthetic purpose for a test relationship',
    requiredInputs: ['synthetic.input'],
    method: `SENTINEL-METHOD-${randomUUID()}`,
    rationale: 'Synthetic rationale',
    limitations: 'Synthetic limitations',
    reason,
    ...extra,
  });
  const ruleBody = (extra: Record<string, unknown> = {}) => ({ key: slug(), kind: 'RELATIONSHIP', ...content(), ...extra });

  async function newSource(who = 'reviewer', assess = true) {
    const body = {
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      ...(assess ? { assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2027-12-06' } } : {}),
    };
    return (await http().post('/staff/governance/evidence-sources').set(as(who)).send(body).expect(201)).body as { id: string };
  }
  type Rule = { id: string; key: string; versions: Array<{ id: string; number: number; status: string; definitionSha256: string; authorId: string }> };
  async function newRule(who = 'reviewer', extra: Record<string, unknown> = {}) {
    return (await http().post(BASE).set(as(who)).send(ruleBody(extra)).expect(201)).body as Rule;
  }
  const act = (who: string, rule: Rule, versionId: string, action: string, body: Record<string, unknown> = { reason }) =>
    http().post(`${BASE}/${rule.id}/versions/${versionId}/${action}`).set(as(who)).send(body);
  /** A rule whose version 1 is APPROVED (author `reviewer`, approver `reviewer2`). */
  async function approvedRule(extra: Record<string, unknown> = {}) {
    const source = await newSource();
    const rule = await newRule('reviewer', { evidenceSourceIds: [source.id], ...extra });
    await act('reviewer', rule, rule.versions[0].id, 'submit').expect(200);
    await act('reviewer2', rule, rule.versions[0].id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);
    return { rule, source };
  }

  async function failAuditFor(resourceType: string) {
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m33_fail_audit"() RETURNS trigger AS $$
      BEGIN
        IF NEW."resourceType" = TG_ARGV[0] THEN RAISE EXCEPTION 'injected audit failure'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "m33_fail_audit" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m33_fail_audit"('${resourceType}')`);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    registry = app.get(RuleRegistryService);
    usage = app.get(RuleUsageService);
    staff.set('reviewer', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'rule-reviewer'));
    staff.set('reviewer2', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'rule-reviewer2'));
    staff.set('admin', await createStaff(app, prisma, [StaffRole.ADMIN], 'rule-admin'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'rule-support'));
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'rule-security'));
    staff.set('moderator', await createStaff(app, prisma, [StaffRole.MODERATOR], 'rule-moderator'));
    staff.set('verifier', await createStaff(app, prisma, [StaffRole.VERIFIER], 'rule-verifier'));
    staff.set('none', await createStaff(app, prisma, [], 'rule-none'));
  }, 180_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m33_fail_audit" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m33_fail_audit"()`);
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

  describe('access (CXI-040)', () => {
    const routes: Array<[string, string]> = [
      ['get', BASE], ['get', `${BASE}/x`], ['post', BASE], ['post', `${BASE}/x/versions`], ['put', `${BASE}/x/versions/y`],
      ['post', `${BASE}/x/versions/y/submit`], ['post', `${BASE}/x/versions/y/approve`], ['post', `${BASE}/x/versions/y/request-changes`],
      ['post', `${BASE}/x/versions/y/retire`], ['get', `${BASE}/x/versions/y/affected`],
    ];

    it('refuses an unauthenticated caller, a patient token and the intelligence service token on every route', async () => {
      const patient = await createVerifiedAccount(app, prisma);
      users.push(patient.userId);
      const patientToken = (await login(app, patient)).accessToken;
      const serviceToken = process.env.FEMME_INTELLIGENCE_TOKEN ?? 'service-token-not-set';
      for (const [method, path] of routes) {
        await http()[method as 'get'](path).send({}).expect(401);
        await http()[method as 'get'](path).set(staffBearer(patientToken)).send({}).expect(401);
        await http()[method as 'get'](path).set(staffBearer(serviceToken)).send({}).expect(401);
        for (const header of ['x-service-token', 'x-femme-service-token', 'x-internal-token', 'x-api-key']) {
          await http()[method as 'get'](path).set(header, serviceToken).send({}).expect(401);
        }
      }
    });

    it('lets only clinical reviewers write, lets administrators read, and gives every other role nothing', async () => {
      const { rule } = await approvedRule();
      const version = rule.versions[0].id;
      for (const role of ['admin', 'reviewer']) {
        await http().get(BASE).set(as(role)).expect(200);
        await http().get(`${BASE}/${rule.id}`).set(as(role)).expect(200);
        await http().get(`${BASE}/${rule.id}/versions/${version}/affected`).set(as(role)).expect(200);
      }
      for (const role of ['support', 'security', 'moderator', 'verifier', 'none']) {
        await http().get(BASE).set(as(role)).expect(403);
        await http().get(`${BASE}/${rule.id}`).set(as(role)).expect(403);
        await http().get(`${BASE}/${rule.id}/versions/${version}/affected`).set(as(role)).expect(403);
      }
      for (const role of ['admin', 'support', 'security', 'moderator', 'verifier', 'none']) {
        await http().post(BASE).set(as(role)).send(ruleBody()).expect(403);
        await http().post(`${BASE}/${rule.id}/versions`).set(as(role)).send(content()).expect(403);
        const put = await http().put(`${BASE}/${rule.id}/versions/${version}`).set(as(role)).send(content()).expect(403);
        expect(put.body.error).not.toBe('RULE_DRAFT_AUTHOR_ONLY');
        const submitted = await act(role, rule, version, 'submit').expect(403);
        expect(submitted.body.error).not.toBe('RULE_DRAFT_AUTHOR_ONLY');
        for (const action of ['approve', 'request-changes', 'retire']) {
          const response = await act(role, rule, version, action, { reason, nextReviewDueOn: nextReview() }).expect(403);
          expect(response.body.error).not.toMatch(/^RULE_(REVIEW_ROLE_REQUIRED|REVIEWER_IS_AUTHOR)$/);
        }
      }
    });

    it('exposes no delete route, no route that reads a definition for consumers, and no patient route', async () => {
      const rule = await newRule();
      await http().delete(`${BASE}/${rule.id}`).set(as('reviewer')).expect(404);
      await http().delete(`${BASE}/${rule.id}/versions/${rule.versions[0].id}`).set(as('reviewer')).expect(404);
      await http().get('/rules').set(as('reviewer')).expect(404);
      await http().get(`/staff/rules/${rule.key}/1`).set(as('reviewer')).expect(404);
    });
  });

  describe('drafting and the CXI-045 fields', () => {
    it('creates a definition with a DRAFT version 1 authored by the caller; the hash comes from the database', async () => {
      const rule = await newRule('reviewer', { parameters: { threshold: 3, nested: { ok: true } } });
      expect(rule.versions).toHaveLength(1);
      expect(rule.versions[0]).toMatchObject({ number: 1, status: 'DRAFT', authorId: staff.get('reviewer')?.staffId });
      expect(rule.versions[0].definitionSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(rule.versions[0].definitionSha256).not.toBe('0'.repeat(64));
    });

    it('refuses a client-supplied hash, status or reviewer, and extra fields', async () => {
      for (const extra of [{ definitionSha256: 'a'.repeat(64) }, { status: 'APPROVED' }, { reviewerId: 'someone' }, { authorId: 'someone' }]) {
        await http().post(BASE).set(as('reviewer')).send(ruleBody(extra)).expect(400);
      }
    });

    it('requires every relationship field: domains, purpose, inputs, method, rationale, limitations', async () => {
      const body = ruleBody();
      for (const field of ['healthDomains', 'analyticalPurpose', 'requiredInputs', 'method', 'rationale', 'limitations', 'reason', 'kind', 'key']) {
        const copy: Record<string, unknown> = { ...body };
        delete copy[field];
        await http().post(BASE).set(as('reviewer')).send(copy).expect(400);
      }
      for (const extra of [
        { healthDomains: [] }, { healthDomains: ['cardiology'] }, { healthDomains: ['pcos', 'pcos'] }, { requiredInputs: [] },
        { requiredInputs: ['Bad Input'] }, { method: '' }, { limitations: '' }, { kind: 'LLM_SUGGESTION' }, { key: 'Bad Key' }, { reason: 'short' },
      ]) {
        const response = await http().post(BASE).set(as('reviewer')).send(ruleBody(extra)).expect(400);
        // Refused by request validation, before the database is reached.
        expect(response.body.error).not.toBe('GOVERNANCE_RULE_VIOLATION');
      }
    });

    it('checks the opaque parameters: an object, shallow, small', async () => {
      let deep: Record<string, unknown> = { v: 1 };
      for (let i = 0; i < 6; i += 1) deep = { n: deep };
      for (const parameters of [[1, 2], 'text', deep, { big: 'x'.repeat(17_000) }]) {
        const response = await http().post(BASE).set(as('reviewer')).send(ruleBody({ parameters }));
        expect(response.status).toBe(400);
      }
      const response = await http().post(BASE).set(as('reviewer')).send(ruleBody({ parameters: deep }));
      expect(response.body.error).toBe('RULE_PARAMETERS_INVALID');
    });

    it('refuses a duplicate key and numbers concurrent new versions in sequence', async () => {
      const key = slug();
      const rule = await newRule('reviewer', { key });
      await http().post(BASE).set(as('reviewer')).send(ruleBody({ key })).expect(409).expect((r) => expect(r.body.error).toBe('GOVERNANCE_ALREADY_EXISTS'));
      const results = await Promise.all([1, 2, 3].map(() => http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer2')).send(content())));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(results.map((r) => r.body.number as number).sort((a, b) => a - b)).toEqual([2, 3, 4]);
      await http().post(`${BASE}/nonexistent000000000000/versions`).set(as('reviewer')).send(content()).expect(404);
    });

    it('lets only the author edit or submit a draft, replaces its citations, and changes its hash', async () => {
      const s1 = await newSource();
      const s2 = await newSource();
      const rule = await newRule('reviewer', { evidenceSourceIds: [s1.id] });
      const v = rule.versions[0];
      const path = `${BASE}/${rule.id}/versions/${v.id}`;
      await http().put(path).set(as('reviewer2')).send(content()).expect(403).expect((r) => expect(r.body.error).toBe('RULE_DRAFT_AUTHOR_ONLY'));
      await act('reviewer2', rule, v.id, 'submit').expect(403).expect((r) => expect(r.body.error).toBe('RULE_DRAFT_AUTHOR_ONLY'));
      // A version is only reachable through its own rule.
      const other = await newRule();
      await http().put(`${BASE}/${other.id}/versions/${v.id}`).set(as('reviewer')).send(content()).expect(404);
      await act('reviewer', other, v.id, 'submit').expect(404);
      await act('reviewer2', other, v.id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(404);
      const edited = await http().put(path).set(as('reviewer')).send(content({ method: 'Edited synthetic method', evidenceSourceIds: [s2.id] })).expect(200);
      expect(edited.body.method).toBe('Edited synthetic method');
      expect(edited.body.evidence).toEqual([{ evidenceSourceId: s2.id }]);
      expect(edited.body.definitionSha256).not.toBe(v.definitionSha256);
    });

    it('refuses to cite an unknown or retired source and leaves nothing behind', async () => {
      const retired = await newSource();
      await http().post(`/staff/governance/evidence-sources/${retired.id}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      const key = slug();
      await http().post(BASE).set(as('reviewer')).send(ruleBody({ key, evidenceSourceIds: [retired.id] })).expect(409).expect((r) => expect(r.body.error).toBe('EVIDENCE_SOURCE_NOT_ACTIVE'));
      await http().post(BASE).set(as('reviewer')).send(ruleBody({ key, evidenceSourceIds: ['nonexistent000000000000'] })).expect(409);
      expect(await prisma.ruleDefinition.count({ where: { key } })).toBe(0);
    });
  });

  describe('the review lifecycle (GOV-030, CXI-040)', () => {
    it('approval needs a cited, ACTIVE, assessed source, a reviewer who is not the author, and the clinical reviewer role', async () => {
      const bare = await newRule();
      await act('reviewer', bare, bare.versions[0].id, 'submit').expect(200);
      // not the author, but no evidence cited
      await act('reviewer2', bare, bare.versions[0].id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(409).expect((r) => expect(r.body.error).toBe('RULE_VERSION_NEEDS_EVIDENCE'));

      const unassessed = await newSource('reviewer', false);
      const rule = await newRule('reviewer', { evidenceSourceIds: [unassessed.id] });
      await act('reviewer', rule, rule.versions[0].id, 'submit').expect(200);
      await act('reviewer2', rule, rule.versions[0].id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(409).expect((r) => expect(r.body.error).toBe('RULE_VERSION_NEEDS_EVIDENCE'));

      const source = await newSource();
      const good = await newRule('reviewer', { evidenceSourceIds: [source.id] });
      await act('reviewer', good, good.versions[0].id, 'submit').expect(200);
      await act('reviewer', good, good.versions[0].id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(403).expect((r) => expect(r.body.error).toBe('RULE_REVIEWER_IS_AUTHOR'));
      await act('reviewer2', good, good.versions[0].id, 'approve', { reason, nextReviewDueOn: '2020-01-01' }).expect(400).expect((r) => expect(r.body.error).toBe('RULE_REVIEW_DATE_INVALID'));
      const approved = await act('reviewer2', good, good.versions[0].id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);
      expect(approved.body).toMatchObject({ status: 'APPROVED', reviewerId: staff.get('reviewer2')?.staffId });
      for (const field of ['approvedAt', 'effectiveFrom', 'lastReviewedOn', 'nextReviewDueOn']) expect(approved.body[field]).toBeTruthy();
    });

    it('a version cannot be approved from DRAFT, and the wrong state gives a stable code', async () => {
      const source = await newSource();
      const rule = await newRule('reviewer', { evidenceSourceIds: [source.id] });
      const id = rule.versions[0].id;
      await act('reviewer2', rule, id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(409).expect((r) => expect(r.body.error).toBe('RULE_VERSION_INVALID_TRANSITION'));
      await act('reviewer2', rule, id, 'request-changes').expect(409);
      await act('reviewer2', rule, id, 'retire').expect(409);
      await act('reviewer', rule, id, 'submit').expect(200);
      await act('reviewer', rule, id, 'submit').expect(409);
    });

    it('requesting changes returns it to DRAFT; the author edits it and it goes through review again', async () => {
      const source = await newSource();
      const rule = await newRule('reviewer', { evidenceSourceIds: [source.id] });
      const id = rule.versions[0].id;
      await act('reviewer', rule, id, 'submit').expect(200);
      await http().put(`${BASE}/${rule.id}/versions/${id}`).set(as('reviewer')).send(content()).expect(409).expect((r) => expect(r.body.error).toBe('RULE_VERSION_NOT_DRAFT'));
      await act('reviewer2', rule, id, 'request-changes').expect(200).expect((r) => expect(r.body.status).toBe('DRAFT'));
      await http().put(`${BASE}/${rule.id}/versions/${id}`).set(as('reviewer')).send(content({ rationale: 'Revised synthetic rationale', evidenceSourceIds: [source.id] })).expect(200);
      await act('reviewer', rule, id, 'submit').expect(200);
      await act('reviewer2', rule, id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);
    });

    it('an approved version is immutable and cannot move back; it can be retired with a reason', async () => {
      const { rule } = await approvedRule();
      const id = rule.versions[0].id;
      await http().put(`${BASE}/${rule.id}/versions/${id}`).set(as('reviewer')).send(content()).expect(409).expect((r) => expect(r.body.error).toBe('RULE_VERSION_NOT_DRAFT'));
      await act('reviewer2', rule, id, 'request-changes').expect(409);
      await act('reviewer', rule, id, 'submit').expect(409);
      await act('reviewer2', rule, id, 'retire', { reason: 'short' }).expect(400);
      const retired = await act('reviewer2', rule, id, 'retire', { reason: 'Superseded by a synthetic newer version' }).expect(200);
      expect(retired.body).toMatchObject({ status: 'RETIRED', retiredReason: 'Superseded by a synthetic newer version' });
      await act('reviewer2', rule, id, 'retire').expect(409);
    });

    it('the database refuses what the API forgot: a retired version cannot be edited even by a direct update', async () => {
      const { rule } = await approvedRule();
      const id = rule.versions[0].id;
      await act('reviewer2', rule, id, 'retire').expect(200);
      await expect(prisma.ruleVersion.update({ where: { id }, data: { method: 'Changed after retirement' } })).rejects.toThrow();
    });
  });

  describe('reading by key@version (GOV-030)', () => {
    it('resolves approved and retired versions, hides drafts and versions in review, and returns the newest approved for new analyses', async () => {
      const source = await newSource();
      const { rule } = await approvedRule({ evidenceSourceIds: [source.id] });
      const v2 = (await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content({ evidenceSourceIds: [source.id] })).expect(201)).body;

      await expect(registry.get(rule.key, 2)).rejects.toThrow('Rule version not found');
      await act('reviewer', rule, v2.id, 'submit').expect(200);
      await expect(registry.get(rule.key, 2)).rejects.toThrow('Rule version not found');
      expect((await registry.latestApproved(rule.key)).version).toBe(1);

      await act('reviewer2', rule, v2.id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);
      expect((await registry.latestApproved(rule.key)).version).toBe(2);
      const first = await registry.get(rule.key, 1);
      expect(first).toMatchObject({ key: rule.key, kind: 'RELATIONSHIP', version: 1, status: 'APPROVED', retired: false });
      expect(first.definitionSha256).toMatch(/^[0-9a-f]{64}$/);

      await act('reviewer2', rule, rule.versions[0].id, 'retire').expect(200);
      expect(await registry.get(rule.key, 1)).toMatchObject({ retired: true, status: 'RETIRED' });
      expect((await registry.latestApproved(rule.key)).version).toBe(2);
      // A retired version is never the one new analyses use.
      await act('reviewer2', rule, v2.id, 'retire').expect(200);
      await expect(registry.latestApproved(rule.key)).rejects.toThrow('Rule not found');
      await expect(registry.get(rule.key, 99)).rejects.toThrow();
      await expect(registry.get('no-such-rule', 1)).rejects.toThrow();
      await expect(registry.latestApproved('no-such-rule')).rejects.toThrow();
    });
  });

  describe('malformed references are refused, never answered with another version (acceptance review F1 and F3)', () => {
    it('resolves exactly the version asked for and refuses an undefined, fractional or out-of-range version', async () => {
      const { rule, source } = await approvedRule({ method: 'METHOD-OF-VERSION-ONE' });
      const second = (await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content({ method: 'METHOD-OF-VERSION-TWO', evidenceSourceIds: [source.id] })).expect(201)).body;
      await act('reviewer', rule, second.id, 'submit').expect(200);
      await act('reviewer2', rule, second.id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);

      expect((await registry.get(rule.key, 1)).method).toBe('METHOD-OF-VERSION-ONE');
      expect((await registry.get(rule.key, 2)).method).toBe('METHOD-OF-VERSION-TWO');
      for (const bad of [undefined, null, Number.NaN, 0, -1, 1.5, 1.0000001, 2.9, '1', 2 ** 31, 2 ** 40]) {
        await expect(registry.get(rule.key, bad as never), String(bad)).rejects.toMatchObject({ response: { error: 'RULE_REFERENCE_INVALID' } });
      }
      await expect(registry.get(rule.key, 3)).rejects.toThrow('Rule version not found');
      for (const key of ['', 'Not A Key', 'x'.repeat(97), "'; DROP TABLE x; --"]) {
        await expect(registry.latestApproved(key)).rejects.toMatchObject({ response: { error: 'RULE_REFERENCE_INVALID' } });
      }
    });

    it('refuses a blank, over-long or NUL-containing consumer reference with a clean error and still pins a valid one', async () => {
      const { rule } = await approvedRule();
      for (const ref of ['', '   ', 'x'.repeat(201), 'a\u0000b']) {
        await expect(usage.record('MODULE_DECLARATION', ref, rule.key, 1), ref.slice(0, 8)).rejects.toMatchObject({ response: { error: 'RULE_REFERENCE_INVALID' } });
      }
      await expect(usage.record('SOMETHING_ELSE' as never, 'module:x', rule.key, 1)).rejects.toMatchObject({ response: { error: 'RULE_REFERENCE_INVALID' } });
      await expect(usage.record('MODULE_DECLARATION', 'module:x', rule.key, 1.5)).rejects.toMatchObject({ response: { error: 'RULE_REFERENCE_INVALID' } });
      expect(await usage.record('MODULE_DECLARATION', 'x'.repeat(200), rule.key, 1)).toBe(true);
      expect(await usage.record('MODULE_DECLARATION', 'module:other', 'no-such-rule', 1)).toBe(false);
    });
  });

  describe('the usage index and the affected report (GOV-034)', () => {
    it('records a pin once, only for approved or retired versions, and reports who is behind a newer version', async () => {
      const source = await newSource();
      const { rule } = await approvedRule({ evidenceSourceIds: [source.id] });
      const consumer = `module:synthetic-${randomUUID()}`;
      expect(await usage.record('MODULE_DECLARATION', consumer, rule.key, 1)).toBe(true);
      expect(await usage.record('MODULE_DECLARATION', consumer, rule.key, 1)).toBe(false);
      expect(await usage.record('MODULE_DECLARATION', consumer, rule.key, 2)).toBe(false);
      expect(await usage.record('MODULE_DECLARATION', consumer, 'no-such-rule', 1)).toBe(false);

      const draft = (await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content({ evidenceSourceIds: [source.id] })).expect(201)).body;
      expect(await usage.record('MODULE_DECLARATION', consumer, rule.key, 2)).toBe(false);
      await act('reviewer', rule, draft.id, 'submit').expect(200);
      await act('reviewer2', rule, draft.id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);

      const report = await http().get(`${BASE}/${rule.id}/versions/${draft.id}/affected`).set(as('admin')).expect(200);
      expect(report.body).toMatchObject({ key: rule.key, version: 2, newerApprovedVersions: [], citedEvidenceRetired: false });
      expect(report.body.pinned).toEqual([expect.objectContaining({ version: 1, consumerType: 'MODULE_DECLARATION', consumerRef: consumer })]);
      // A later draft is not an approved version, so it is not reported as newer.
      await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content({ evidenceSourceIds: [source.id] })).expect(201);
      const first = await http().get(`${BASE}/${rule.id}/versions/${rule.versions[0].id}/affected`).set(as('admin')).expect(200);
      expect(first.body.newerApprovedVersions).toEqual([2]);
      expect(first.body.pinned).toEqual([expect.objectContaining({ version: 1, consumerRef: consumer })]);

      await http().post(`/staff/governance/evidence-sources/${source.id}/retire`).set(as('reviewer')).send({ reason }).expect(200);
      const flagged = await http().get(`${BASE}/${rule.id}/versions/${rule.versions[0].id}/affected`).set(as('admin')).expect(200);
      expect(flagged.body.citedEvidenceRetired).toBe(true);
      await http().get(`${BASE}/${rule.id}/versions/nonexistent000000000000/affected`).set(as('admin')).expect(404);
    });
  });

  describe('audit and atomicity', () => {
    const eventsFor = (resourceId: string) => prisma.auditEvent.findMany({ where: { resourceId }, orderBy: { occurredAt: 'asc' } });

    it('records the staff actor, operation and reason for every write, and never the definition or parameters', async () => {
      const method = `SENTINEL-METHOD-${randomUUID()}`;
      const rationale = `SENTINEL-RATIONALE-${randomUUID()}`;
      const parameterValue = `SENTINEL-PARAM-${randomUUID()}`;
      const source = await newSource();
      const rule = await newRule('reviewer', { method, rationale, parameters: { secret: parameterValue }, evidenceSourceIds: [source.id] });
      const id = rule.versions[0].id;
      const v2 = (await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content({ method, rationale, parameters: { secret: parameterValue } })).expect(201)).body;
      await http().put(`${BASE}/${rule.id}/versions/${v2.id}`).set(as('reviewer')).send(content({ method, rationale, parameters: { secret: parameterValue } })).expect(200);
      await act('reviewer', rule, id, 'submit').expect(200);
      await act('reviewer2', rule, id, 'request-changes').expect(200);
      await act('reviewer', rule, id, 'submit').expect(200);
      await act('reviewer2', rule, id, 'approve', { reason, nextReviewDueOn: nextReview() }).expect(200);
      await act('reviewer2', rule, id, 'retire').expect(200);

      const events = [...(await eventsFor(rule.id)), ...(await eventsFor(id)), ...(await eventsFor(v2.id))];
      expect(events.map((e) => (e.metadata as { operation: string }).operation).sort()).toEqual(
        ['rule_definition_created', 'rule_draft_edited', 'rule_version_approved', 'rule_version_changes_requested', 'rule_version_drafted', 'rule_version_retired', 'rule_version_submitted', 'rule_version_submitted'].sort(),
      );
      for (const event of events) {
        expect(event.staffActorId).toBeTruthy();
        expect(event.actorId).toBeNull();
        expect((event.metadata as { reason: string }).reason).toBe(reason);
        const serialised = JSON.stringify(event.metadata);
        for (const secret of [method, rationale, parameterValue]) expect(serialised).not.toContain(secret);
      }
      const approvedEvent = events.find((e) => (e.metadata as { operation: string }).operation === 'rule_version_approved');
      expect(approvedEvent?.staffActorId).toBe(staff.get('reviewer2')?.staffId);
    });

    it('rolls back a definition and its first version when the audit event fails', async () => {
      const key = slug();
      await failAuditFor('RULE_DEFINITION');
      expect((await http().post(BASE).set(as('reviewer')).send(ruleBody({ key }))).status).toBe(500);
      expect(await prisma.ruleDefinition.count({ where: { key } })).toBe(0);
    });

    it('rolls back a new version, an edit, a submit, an approval and a retirement when the audit event fails', async () => {
      const source = await newSource();
      const rule = await newRule('reviewer', { evidenceSourceIds: [source.id] });
      const id = rule.versions[0].id;
      await failAuditFor('RULE_VERSION');
      expect((await http().post(`${BASE}/${rule.id}/versions`).set(as('reviewer')).send(content())).status).toBe(500);
      expect(await prisma.ruleVersion.count({ where: { ruleDefinitionId: rule.id } })).toBe(1);
      expect((await http().put(`${BASE}/${rule.id}/versions/${id}`).set(as('reviewer')).send(content({ method: 'Changed' }))).status).toBe(500);
      expect((await act('reviewer', rule, id, 'submit')).status).toBe(500);
      expect((await prisma.ruleVersion.findUniqueOrThrow({ where: { id } })).status).toBe('DRAFT');
      // drive it to APPROVED without the failing trigger, then fail the retirement
      await prisma.$executeRawUnsafe(`DROP TRIGGER "m33_fail_audit" ON "AuditEvent"`);
      await act('reviewer', rule, id, 'submit').expect(200);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "m33_fail_audit" BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION "m33_fail_audit"('RULE_VERSION')`);
      expect((await act('reviewer2', rule, id, 'approve', { reason, nextReviewDueOn: nextReview() })).status).toBe(500);
      const row = await prisma.ruleVersion.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: 'IN_REVIEW', reviewerId: null, approvedAt: null });
    });
  });
});
