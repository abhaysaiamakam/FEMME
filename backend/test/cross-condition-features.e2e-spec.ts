import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionFeatureEngine, type FeatureRun } from '../src/modules/cross-condition/relationship/feature-engine.service.js';
import type { PhaseItem, WindowItem } from '../src/modules/cross-condition/relationship/features.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M11.2 Stage B (CXI-022), from end to end: her records made through the application, a relationship approved by two staff,
 * real consent. The relationship and every number in it are **synthetic** and state no clinical fact.
 */
describe('Cross-condition feature engine (e2e, M11.2 Stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let engine: CrossConditionFeatureEngine;
  const users: string[] = [];
  let policyId: string;
  let her: { userId: string; auth: { Authorization: string } };
  let other: { userId: string; auth: { Authorization: string } };
  const run = randomUUID().slice(0, 8);
  const key = `e2e-m112b-${run}`;
  const reason = 'M11.2 e2e synthetic fixture';
  const http = () => request(app.getHttpServer());
  const post = async (who: { auth: { Authorization: string } }, path: string, body: object) => (await http().post(path).set(who.auth).send(body).expect(201)).body as { id: string };
  // fixed days well in the past, so that the arithmetic below does not move
  const WINDOW = { from: '2025-01-01', to: '2025-03-31' };
  const TODAY = new Date().toISOString().slice(0, 10);

  const account = async (consent: boolean) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const who = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    if (consent) await http().post('/consent/grant').set(who.auth).send({ policyId, accepted: true }).expect(201);
    return who;
  };
  const mine = (result: FeatureRun) => {
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    return result.results.find((item) => item.relationship.key === key);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    engine = app.get(CrossConditionFeatureEngine);
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
        status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
      },
    })).id;
    her = await account(true);
    other = await account(true);
    await post(her, '/health/cycles', { periodStart: '2025-01-03', periodEnd: '2025-01-07' });
    await post(her, '/health/cycles', { periodStart: '2025-01-31', periodEnd: '2025-02-04' });
    for (const value of ['2025-01-05', '2025-01-20', '2025-01-30', '2025-02-10']) await post(her, '/health/symptoms', { name: 'Headache', startedOn: { value, precision: 'DAY' } });
    await post(her, '/health/symptoms', { name: 'Headache', startedOn: { value: '2025-03', precision: 'MONTH' } });
    await post(other, '/health/symptoms', { name: 'Headache', startedOn: { value: '2025-01-15', precision: 'DAY' } });
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
      }
    } finally {
      await app?.close();
    }
  });

  it('computes nothing for a relationship nobody has approved', async () => {
    expect(mine(await engine.compute(her.userId, WINDOW, TODAY))).toBeUndefined();
  });

  it('once two people approve one, gives her cycle phases, windows and counts, hand-checked', async () => {
    const author: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112b-author');
    const approver: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112b-approver');
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic test relationship', requiredInputs: ['cycles', 'symptoms.headache'], method: 'Synthetic',
      rationale: 'Synthetic', limitations: 'Synthetic limitation', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [
        { type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 12 },
        { type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: 2, daysAfter: 2 },
        { type: 'series', of: 'symptoms.headache', per: 'month' },
      ] },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body);
    await act(author, 'submit', { reason }).expect(200);
    await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);

    const result = await engine.compute(her.userId, WINDOW, TODAY);
    const item = mine(result)!;
    if (item.status !== 'RAN') throw new Error(JSON.stringify(item));
    expect(item).toMatchObject({ limitations: 'Synthetic limitation', relationship: { version: 1 }, features: { status: 'COMPUTED', completeCycles: 1 } });
    expect(result.status === 'OK' && result.datasetFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.status === 'OK' && result.historyFrom).toBeNull();

    const phases = (item.features.features[0] as { items: PhaseItem[] }).items;
    expect(phases.map((entry) => [entry.day, entry.cycleDay, entry.phase, entry.noPhase])).toEqual([
      ['2025-01-05', 3, 'MENSTRUAL', null],
      ['2025-01-20', 18, 'LUTEAL', null], // 11 days before 31 January
      ['2025-01-30', 28, 'LUTEAL', null],
      ['2025-02-10', 11, null, 'CYCLE_NOT_COMPLETE'],
    ]);
    const windows = (item.features.features[1] as { items: WindowItem[] }).items;
    expect(windows.map((entry) => [entry.day, entry.proximity, entry.offset])).toEqual([
      ['2025-01-05', 'WITHIN', 2], ['2025-01-20', 'NOT_WITHIN', -11], ['2025-01-30', 'WITHIN', -1], ['2025-02-10', 'NOT_WITHIN', 10],
    ]);
    expect((item.features.features[2] as { months: Array<{ month: string; count: number }> }).months.map((entry) => [entry.month, entry.count])).toEqual([['2025-01', 3], ['2025-02', 1], ['2025-03', 1]]);
    expect(item.features.inputs.find((input) => input.name === 'symptoms.headache')).toMatchObject({ inWindow: 5, withDay: 4, coarseDate: 1 });
    // no wording of hers travels: the features carry identifiers, days and codes only
    expect(JSON.stringify(result)).not.toContain('Headache');
    expect(await engine.compute(her.userId, WINDOW, TODAY)).toEqual(result);
  });

  it('counts from a period before the window that was asked for', async () => {
    const item = mine(await engine.compute(her.userId, { from: '2025-01-10', to: '2025-01-25' }, TODAY))!;
    if (item.status !== 'RAN') throw new Error('did not run');
    expect((item.features.features[0] as { items: PhaseItem[] }).items).toEqual([expect.objectContaining({ day: '2025-01-20', cycleDay: 18, periodStart: '2025-01-03' })]);
  });

  it('uses only the person\'s own records', async () => {
    const item = mine(await engine.compute(other.userId, WINDOW, TODAY))!;
    if (item.status !== 'RAN') throw new Error('did not run');
    // she has periods recorded; this person has none, and none of hers are borrowed
    expect(item.features).toMatchObject({ status: 'INSUFFICIENT_DATA', features: [], shortfall: [{ of: 'input', input: 'cycles', needed: 1, have: 0 }] });
    expect(item.features.inputs.find((input) => input.name === 'symptoms.headache')).toMatchObject({ inWindow: 1, withDay: 1 });
  });

  it('computes nothing without consent, or for a malformed window', async () => {
    const stranger = await account(false);
    expect(await engine.compute(stranger.userId, WINDOW, TODAY)).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'CONSENT_NOT_GRANTED' });
    expect(await engine.compute(her.userId, { from: '2025-03-01', to: '2025-01-01' }, TODAY)).toEqual({ status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW' });
  });
});
