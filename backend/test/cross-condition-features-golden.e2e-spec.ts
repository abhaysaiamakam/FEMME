import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionFeatureEngine, type FeatureRun, type RelationshipResult } from '../src/modules/cross-condition/relationship/feature-engine.service.js';
import type { CycleItem, MonthItem, PhaseItem, PositionItem, WindowItem } from '../src/modules/cross-condition/relationship/features.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { codeLabTest } from '../src/modules/laboratory-results/lab-test-coding.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * The golden scenario of M11.2 (CXI-022, CXI-002): a migraine and cycle history made through the application, four
 * **synthetic** relationships approved by two staff, and every value below worked out by hand from the inputs. No
 * relationship here states a clinical fact; no number is a recommendation.
 */
describe('Cross-condition feature engine: golden scenario (e2e, M11.2 Stage C)', () => {
  const WINDOW = { from: '2026-01-01', to: '2026-06-30' };
  const TODAY = new Date().toISOString().slice(0, 10);
  const run = randomUUID().slice(0, 8);
  const reason = 'M11.2 e2e synthetic fixture';

  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let policyId: string;
  let result: Extract<FeatureRun, { status: 'OK' }>;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
        status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
      },
    })).id;
    const created = await createVerifiedAccount(app, prisma);
    userId = created.userId;
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    await http().post('/consent/grant').set(auth).send({ policyId, accepted: true }).expect(201);
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    const day = (value: string) => ({ value, precision: 'DAY' });
    const at = (value: string) => ({ value, precision: 'DATETIME', timeZone: 'Asia/Kolkata' });

    await post('/health/cycles', { periodStart: '2026-01-03', periodEnd: '2026-01-07' });
    await post('/health/cycles', { periodStart: '2026-02-05', periodEnd: '2026-02-09' });
    await post('/health/cycles', { periodStart: '2026-03-12' });
    await post('/health/symptoms', { name: 'Headache', startedOn: at('2026-01-02T18:30:00+05:30') });
    await post('/health/symptoms', { name: 'headaches', startedOn: day('2026-02-04') });
    await post('/health/symptoms', { name: 'Headache', startedOn: at('2026-03-10T00:30:00+05:30') }); // 9 March in UTC, 10 March to her
    await post('/health/symptoms', { name: 'Headache', startedOn: { value: '2026-02', precision: 'MONTH' } });
    await post('/health/symptoms', { name: 'Headache', startedOn: day('2026-04-20') });
    await post('/health/symptoms', { name: 'Nausea', startedOn: day('2026-02-04') });
    const medicine = await post('/health/medications', { name: 'Synthetic medicine', status: 'ACTIVE', startedOn: day('2025-12-01') });
    await post(`/health/medications/${medicine.id}/doses`, { status: 'TAKEN', takenAt: '2026-01-02T15:00:00Z' });
    await post(`/health/medications/${medicine.id}/doses`, { status: 'TAKEN', takenAt: '2026-02-06T09:00:00Z' });
    await prisma.laboratoryResult.create({
      data: { userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry, testName: 'TSH', ...codeLabTest('TSH'), value: '2.4', collectedOn: new Date('2026-02-10'), collectedPrecision: 'DAY' },
    });

    const author: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112g-author');
    const approver: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112g-approver');
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const approve = async (name: string, requiredInputs: string[], features: object[]) => {
      const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
        key: `e2e-m112g-${run}-${name}`, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic golden scenario', requiredInputs, method: 'Synthetic',
        rationale: 'Synthetic', limitations: `Synthetic limitation ${name}`, reason, evidenceSourceIds: [source.id], parameters: { schema: 'cxi-relationship/1', features },
      }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
      const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body);
      await act(author, 'submit', { reason }).expect(200);
      await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);
    };
    const of = 'symptoms.headache';
    await approve('cycle', ['cycles', of], [
      { type: 'cycle-position', of }, { type: 'cycle-phase', of, lutealDays: 12, periovulatoryDays: 3 },
      { type: 'event-window', of, around: 'period-start', daysBefore: 2, daysAfter: 2 }, { type: 'series', of, per: 'cycle' }, { type: 'series', of, per: 'month' },
    ]);
    await approve('medicine', [of, 'medication-doses'], [{ type: 'event-window', of: 'medication-doses', around: of, daysBefore: 0, daysAfter: 1 }]);
    await approve('sleep', [of, 'sleep'], [{ type: 'series', of, per: 'month' }]);
    await approve('thyroid', ['laboratory-results.tsh'], [{ type: 'series', of: 'laboratory-results.tsh', per: 'month' }]);

    const computed = await app.get(CrossConditionFeatureEngine).compute(userId, WINDOW, TODAY);
    if (computed.status !== 'OK') throw new Error(JSON.stringify(computed));
    result = computed;
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: userId } });
        await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
      }
    } finally {
      await app?.close();
    }
  });

  const named = (name: string): RelationshipResult => result.results.find((item) => item.relationship.key === `e2e-m112g-${run}-${name}`)!;
  const ran = (name: string) => {
    const item = named(name);
    if (item.status !== 'RAN') throw new Error(JSON.stringify(item));
    return item;
  };
  const list = <T>(name: string, index: number, field: 'items' | 'months' | 'cycles' = 'items'): T[] => (ran(name).features.features[index] as unknown as Record<string, T[]>)[field];

  it('cycle position: each headache has her cycle day, or says why not', () => {
    expect(list<PositionItem>('cycle', 0).map((item) => [item.day, item.cycleDay, item.daysBeforeNext, item.cycleLength, item.reason])).toEqual([
      ['2026-01-02', null, null, null, 'BEFORE_FIRST_RECORDED_PERIOD'],
      ['2026-02-04', 33, 1, 33, null],
      ['2026-03-10', 34, 2, 35, null],
      ['2026-04-20', 40, null, null, null],
    ]);
  });

  it('phase and nearness to a period', () => {
    expect(list<PhaseItem>('cycle', 1).map((item) => [item.day, item.phase, item.noPhase])).toEqual([
      ['2026-01-02', null, 'NO_CYCLE_DAY'], ['2026-02-04', 'LUTEAL', null], ['2026-03-10', 'LUTEAL', null], ['2026-04-20', null, 'CYCLE_NOT_COMPLETE'],
    ]);
    expect(list<WindowItem>('cycle', 2).map((item) => [item.day, item.proximity, item.offset])).toEqual([
      ['2026-01-02', 'WITHIN', -1], ['2026-02-04', 'WITHIN', -1], ['2026-03-10', 'WITHIN', -2], ['2026-04-20', 'NOT_WITHIN', 39],
    ]);
  });

  it('counts per cycle and per month, with denominators: the month-only headache counts in its month and in no cycle', () => {
    expect(list<CycleItem>('cycle', 3, 'cycles').map((item) => [item.periodStart, item.length, item.count, item.complete, item.partial])).toEqual([
      ['2026-01-03', 33, 1, true, false], ['2026-02-05', 35, 1, true, false], ['2026-03-12', null, 1, false, true],
    ]);
    expect(list<MonthItem>('cycle', 4, 'months').map((item) => [item.month, item.count, item.anyRecords])).toEqual([
      ['2026-01', 1, true], ['2026-02', 2, true], ['2026-03', 1, true], ['2026-04', 1, true], ['2026-05', 0, false], ['2026-06', 0, false],
    ]);
    expect(ran('cycle').features).toMatchObject({ status: 'COMPUTED', completeCycles: 2 });
    expect(ran('cycle').features.inputs.find((input) => input.name === 'symptoms.headache')).toMatchObject({ inWindow: 5, withDay: 4, coarseDate: 1 });
  });

  it('doses near a headache, on the day or the day before', () => {
    expect(list<WindowItem>('medicine', 0).map((item) => [item.day, item.proximity, item.offset])).toEqual([['2026-01-02', 'WITHIN', 0], ['2026-02-06', 'NOT_WITHIN', 2]]);
  });

  it('the thyroid series counts her one TSH result in February', () => {
    expect(list<MonthItem>('thyroid', 0, 'months').map((item) => item.count)).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('a relationship that needs sleep does not run, and says why', () => {
    expect(named('sleep')).toMatchObject({ status: 'CANNOT_RUN', reason: 'INPUT_DENIED', detail: 'sleep' });
  });

  it('carries each relationship\'s own limitations and no causal or advisory word', () => {
    expect(ran('cycle').limitations).toBe('Synthetic limitation cycle');
    const shown = JSON.stringify(result.results.filter((item) => item.relationship.key.startsWith(`e2e-m112g-${run}-`)).map((item) => (item.status === 'RAN' ? item.features : item))).toLowerCase();
    expect(shown).not.toMatch(/caus|trigger|because|due to|should|risk|likely|normal|advis|recommend/);
  });
});
