import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import type { DomainReport } from '../src/modules/cross-condition/dataset.types.js';
import { READABLE_DOMAINS } from '../src/modules/cross-condition/domain-registry.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { RelationshipCatalog } from '../src/modules/cross-condition/relationship/relationship-catalog.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M11.2 Stage A (CXI-022): the engine only ever sees relationships two people approved in the registry. Every rule here is
 * **synthetic**, exists for this test only, and states no clinical fact.
 */
describe('Cross-condition relationships: eligibility (e2e, M11.2 Stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let catalog: RelationshipCatalog;
  let author: TestStaff;
  let approver: TestStaff;
  const run = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const BASE = '/staff/governance/rules';
  const reason = 'M11.2 e2e synthetic fixture';
  const today = new Date().toISOString().slice(0, 10);
  const DOMAINS: DomainReport[] = READABLE_DOMAINS.map((domain) => ({ domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ', reason: null, read: 0, kept: 0, excluded: {} }));

  type Rule = { id: string; key: string; versions: Array<{ id: string; number: number }> };
  const parameters = (lutealDays: number) => ({ schema: 'cxi-relationship/1', features: [{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays }] });
  const content = (extra: Record<string, unknown> = {}) => ({
    healthDomains: ['migraine'], analyticalPurpose: 'Synthetic test relationship', requiredInputs: ['cycles', 'symptoms.headache'], method: 'Synthetic method',
    rationale: 'Synthetic rationale', limitations: 'Synthetic limitation', parameters: parameters(12), reason, ...extra,
  });
  const source = async () => (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
    type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
    assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
  }).expect(201)).body as { id: string };
  const create = async (name: string, extra: Record<string, unknown> = {}) => (await http().post(BASE).set(staffBearer(author.token)).send({ key: `e2e-m112-${run}-${name}`, kind: 'RELATIONSHIP', ...content(extra) }).expect(201)).body as Rule;
  const act = (who: TestStaff, rule: Rule, versionId: string, action: string, body: Record<string, unknown> = { reason }) =>
    http().post(`${BASE}/${rule.id}/versions/${versionId}/${action}`).set(staffBearer(who.token)).send(body);
  const approve = async (rule: Rule, versionId: string) => {
    await act(author, rule, versionId, 'submit').expect(200);
    await act(approver, rule, versionId, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);
  };
  /** This run's relationships only: other suites create rules too. */
  const mine = async (domains = DOMAINS, date = today) =>
    Object.fromEntries((await catalog.eligible(domains, date)).filter((item) => item.relationship.key.startsWith(`e2e-m112-${run}-`)).map((item) => [item.relationship.key.slice(`e2e-m112-${run}-`.length), item]));

  let approved: Rule;
  let evidence: { id: string };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    catalog = app.get(RelationshipCatalog);
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112-approver');
    evidence = await source();
    approved = await create('approved', { evidenceSourceIds: [evidence.id] });
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) await removeTestStaff(prisma);
    } finally {
      await app?.close();
    }
  });

  it('a draft and a version in review are invisible; only approval by a second person makes it run', async () => {
    expect(await mine()).toEqual({});
    await act(author, approved, approved.versions[0].id, 'submit').expect(200);
    expect(await mine()).toEqual({});
    await act(author, approved, approved.versions[0].id, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(403);
    expect(await mine()).toEqual({});
    await act(approver, approved, approved.versions[0].id, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);
    expect((await mine()).approved).toMatchObject({ status: 'RUNNABLE', relationship: { version: 1 }, limitations: 'Synthetic limitation', reviewOverdue: false });
    expect((await mine()).approved.relationship).toHaveProperty('definitionSha256', expect.stringMatching(/^[0-9a-f]{64}$/));
  });

  it('is not in effect before the day it was approved', async () => {
    expect((await mine(DOMAINS, '2020-01-01')).approved).toBeUndefined();
  });

  it('a newer approved version takes over; a draft of a newer one does not; retiring it goes back', async () => {
    const draft = (await http().post(`${BASE}/${approved.id}/versions`).set(staffBearer(author.token)).send(content({ parameters: parameters(10), evidenceSourceIds: [evidence.id] })).expect(201)).body as Rule | { id: string };
    const versionId = 'versions' in draft ? draft.versions.at(-1)!.id : draft.id;
    expect((await mine()).approved.relationship.version).toBe(1);
    await approve(approved, versionId);
    const now = (await mine()).approved;
    expect(now.relationship.version).toBe(2);
    expect(now.status === 'RUNNABLE' && now.spec.features[0]).toMatchObject({ lutealDays: 10 });
    await act(approver, approved, versionId, 'retire').expect(200);
    expect((await mine()).approved.relationship.version).toBe(1);
  });

  it('a relationship asking for what is not read, or with settings the engine does not know, cannot run and says why', async () => {
    const sleep = await create('sleep', { requiredInputs: ['symptoms.headache', 'cycles', 'food'], evidenceSourceIds: [evidence.id] });
    const odd = await create('odd', { parameters: { schema: 'cxi-relationship/1', features: [{ type: 'correlation' }] }, evidenceSourceIds: [evidence.id] });
    for (const rule of [sleep, odd]) await approve(rule, rule.versions[0].id);
    const all = await mine();
    expect(all.sleep).toMatchObject({ status: 'CANNOT_RUN', reason: 'INPUT_NOT_READ', detail: 'food' });
    expect(all.odd).toMatchObject({ status: 'CANNOT_RUN', reason: 'INVALID_PARAMETERS' });
  });

  it('a domain refused to this dataset stops it', async () => {
    const denied = DOMAINS.map((item) => (item.domain === 'symptoms' ? { ...item, status: 'DENIED' as const } : item));
    expect((await mine(denied)).approved).toMatchObject({ status: 'CANNOT_RUN', reason: 'INPUT_DENIED', detail: 'symptoms' });
  });

  it('the registry itself hands over approved relationship versions only: no draft, none in review, none retired, no other kind', async () => {
    const draft = await create('still-draft', { evidenceSourceIds: [evidence.id] });
    const waiting = await create('in-review', { evidenceSourceIds: [evidence.id] });
    await act(author, waiting, waiting.versions[0].id, 'submit').expect(200);
    const gone = await create('gone', { evidenceSourceIds: [evidence.id] });
    await approve(gone, gone.versions[0].id);
    await act(approver, gone, gone.versions[0].id, 'retire').expect(200);
    const threshold = (await http().post(BASE).set(staffBearer(author.token)).send({ key: `e2e-m112-${run}-threshold`, kind: 'THRESHOLD', ...content({ evidenceSourceIds: [evidence.id] }) }).expect(201)).body as Rule;
    await approve(threshold, threshold.versions[0].id);

    const handed = await app.get(RuleRegistryService).approvedRelationships();
    expect(handed.every((item) => item.status === 'APPROVED' && item.kind === 'RELATIONSHIP')).toBe(true);
    const keys = handed.map((item) => item.key);
    for (const hidden of [draft, waiting, gone, threshold]) expect(keys).not.toContain(hidden.key);
    expect(keys).toContain(approved.key);
  });

  it('retiring a cited source stops it, and retiring the rule removes it', async () => {
    await http().post(`/staff/governance/evidence-sources/${evidence.id}/retire`).set(staffBearer(approver.token)).send({ reason }).expect(200);
    expect((await mine()).approved).toMatchObject({ status: 'CANNOT_RUN', reason: 'EVIDENCE_RETIRED' });
    await act(approver, approved, approved.versions[0].id, 'retire').expect(200);
    expect((await mine()).approved).toBeUndefined();
  });
});
