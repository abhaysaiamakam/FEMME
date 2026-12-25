import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { RelationshipFindingService } from '../src/modules/cross-condition/relationship/relationship-finding.service.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../src/modules/findings/findings.constants.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M11.5 stage B, CXI-002 with synthetic data: one woman with PCOS, migraine, periods, disturbed sleep, a medicine and
 * thyroid results. Every relationship, number and record here is synthetic; none is approved for use.
 */
describe('The cross-condition scenario (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  let her: { id: string; auth: { Authorization: string } };
  const users: string[] = [];
  const run = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const reason = 'M11.5 e2e synthetic scenario';
  const of = 'symptoms.headache';
  const today = new Date().toISOString().slice(0, 10);
  const day = (start: string, plus: number) => new Date(Date.parse(`${start}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
  const STARTS = ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21', '2025-06-18', '2025-07-16'];
  const window = { daysBefore: 2, daysAfter: 2 };
  const gates = { coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } };
  const keys: Record<string, string> = {};

  const post = async (path: string, body: object) => {
    const response = await http().post(path).set(her.auth).send(body);
    if (response.status !== 201) throw new Error(`${path} ${response.status} ${JSON.stringify(response.body.message)}`);
    return response.body as { id: string };
  };

  const relationship = async (name: string, requiredInputs: string[], parameters: Record<string, unknown>) => {
    const key = `e2e-m115-${name}-${run}`;
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic', requiredInputs, method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', reason,
      evidenceSourceIds: [source.id], parameters: { schema: 'cxi-relationship/1', ...parameters },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    for (const [who, action, body] of [[author, 'submit', { reason }], [approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }]] as const) {
      await http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    }
    keys[name] = key;
  };

  type Analysis = { analysis: { type: string }; status: string; result: Record<string, any>; limitations: string[]; alsoRecorded?: unknown; checked?: string };
  const stored = async (name: string) => {
    const finding = await prisma.finding.findFirstOrThrow({ where: { userId: her.id, analysisKey: RELATIONSHIP_ANALYSIS_KEY, subjectKey: keys[name], status: 'CURRENT' } });
    return { id: finding.id, result: finding.result as unknown as { analyses: Analysis[]; recordedOnTime?: unknown }, limitations: finding.limitations };
  };
  const only = async (name: string, type: string) => (await stored(name)).result.analyses.find((item) => item.analysis.type === type)!;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm115-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm115-approver');
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    her = { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await post('/consent/grant', { policyId, accepted: true });

    for (const start of STARTS) await post('/health/cycles', { periodStart: start, periodEnd: day(start, 4) });
    // a headache the day before six of the seven later periods
    for (const start of STARTS.slice(1, 7)) await post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, -1), precision: 'DAY' } });
    for (const on of ['2025-01-28', '2025-02-25', '2025-03-10']) await post('/health/symptoms', { name: 'Disturbed sleep', startedOn: { value: on, precision: 'DAY' } });
    // she also records her weight through each cycle, so the other days are not blank
    for (const start of STARTS.slice(0, 7)) for (const offset of [7, 14]) await post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(start, offset), precision: 'DAY' } });
    await post('/health/conditions', { name: 'PCOS' });
    const medicine = await post('/health/medications', { name: 'Synthetic medicine', status: 'ACTIVE', startedOn: { value: '2025-04-01', precision: 'DAY' } });
    for (const on of ['2025-04-05', '2025-04-06']) await post(`/health/medications/${medicine.id}/doses`, { status: 'TAKEN', takenAt: `${on}T09:00:00Z` });
    // laboratory results only come from documents she confirms, so these are put in place directly
    for (const [on, value] of [['2025-02-10', '2.1'], ['2025-05-12', '3.4']]) {
      await prisma.laboratoryResult.create({
        data: { userId: her.id, testName: 'TSH', testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'TSH', testDisplay: 'TSH', testVersion: 1, testLoinc: '3016-3', value, unit: 'mIU/L', collectedOn: new Date(on), collectedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry },
      });
    }

    await relationship('headache', ['cycles', of, 'medications'], {
      features: [{ type: 'cycle-position', of }], episodeFreeDays: 1, recordedWithinDays: 1,
      analyses: [
        { type: 'recurrence', of, window, atLeast: { cycles: 2, of: 3 }, ...gates, alsoRecorded: ['symptoms.sleep_disturbance', 'medication-doses'], changes: ['medications'] },
        { type: 'exposure', of, window, alpha: 0.05, minEvents: 3, ...gates },
        { type: 'before-after', of, change: 'medications', days: 60, minLoggedShare: 0.05 },
      ],
    });
    await relationship('lengths', ['cycles', 'conditions.pcos'], { features: [], analyses: [{ type: 'cycle-lengths', shorterThan: 21, longerThan: 35 }] });
    await relationship('thyroid', ['conditions.pcos', 'laboratory-results.tsh'], { features: [{ type: 'series', of: 'laboratory-results.tsh', per: 'month' }] });
    // the same count, asked for more cycles than she has in each half
    await relationship('thin', ['cycles', of], { features: [{ type: 'cycle-position', of }], analyses: [{ type: 'recurrence', of, window, atLeast: { cycles: 2, of: 3 }, ...gates, halves: { minCycles: 20 } }] });
    const ran = await app.get(RelationshipFindingService).refresh(her.id, today);
    expect(ran.filter((item) => Object.values(keys).includes(item.relationship)).map((item) => item.outcome)).toEqual(['WRITTEN', 'WRITTEN', 'WRITTEN', 'WRITTEN']);
  }, 240_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    // her findings pin the rule versions, so they go first
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  it('counts the headaches around her periods, what else she recorded then, and the change she recorded', async () => {
    const count = await only('headache', 'recurrence');
    expect(count.result).toMatchObject({
      cycles: 7, withEvent: 6, earlier: { cycles: 3, withEvent: 3 }, later: { cycles: 4, withEvent: 3 }, stated: true,
      changes: [{ change: 'medications', on: '2025-04-01', before: { cycles: 3, withEvent: 3 }, since: { cycles: 4, withEvent: 3 } }],
    });
    expect(count.alsoRecorded).toEqual([
      { name: 'symptoms.sleep_disturbance', status: 'COUNTED', inWindow: { daysWith: 2, days: 35 }, outside: { daysWith: 1, days: 161 } },
      { name: 'medication-doses', status: 'COUNTED', inWindow: { daysWith: 0, days: 35 }, outside: { daysWith: 2, days: 161 } },
    ]);
    expect(count.limitations).toEqual(expect.arrayContaining(['RECORDED_TOGETHER_IS_NOT_CAUSE', 'RULES_NOTHING_OUT']));
    expect(count.checked).toBeUndefined();
    expect((await only('headache', 'exposure')).result).toMatchObject({ verdict: 'MORE_THAN_EXPECTED' });
  });

  it('shows days before and since the medicine, and says that does not show it works (MED-041)', async () => {
    const change = await only('headache', 'before-after');
    expect(change.result).toMatchObject({ changes: [{ on: '2025-04-01', before: { days: 60, eventDays: 2 }, since: { days: 60, eventDays: 2 } }] });
    expect(change.limitations).toEqual(expect.arrayContaining(['DOES_NOT_SHOW_THE_CHANGE_MADE_THE_DIFFERENCE', 'DOES_NOT_PROVE_EFFECTIVENESS']));
  });

  it('says how much was written down at the time, which for entries added later is none', async () => {
    expect((await stored('headache')).result.recordedOnTime).toEqual([{ name: of, counted: 6, onTime: 0, unknown: 0 }]);
  });

  it('counts her cycle lengths and lists her thyroid history without reading anything into either', async () => {
    const lengths = await only('lengths', 'cycle-lengths');
    expect(lengths.result).toMatchObject({ cycles: 7, shorter: 0, longer: 0, shortest: 28, longest: 28 });
    expect(lengths.limitations).toContain('A_LONG_GAP_MAY_BE_A_PERIOD_NOT_RECORDED');
    const thyroid = await stored('thyroid');
    expect(thyroid.result.analyses).toEqual([]);
  });

  it('never calls too little data "checked" (R10)', async () => {
    const thin = await only('thin', 'recurrence');
    expect([thin.status, thin.result, thin.checked]).toEqual(['NOT_ENOUGH_DATA', null, undefined]);
  });

  it('gives the evidence behind each, with no word of cause, diagnosis, effect or direction', async () => {
    for (const name of ['headache', 'lengths', 'thyroid']) {
      const { id, result } = await stored(name);
      const answer = (await http().get(`/health/findings/${id}/evidence`).set(her.auth).expect(200)).body;
      expect(answer.supportingRecords.state, name).toBe('RECORDED');
      expect(JSON.stringify([result, answer.missingInformation, answer.method.howCalculated]), name).not.toMatch(/caus(es|ed)\b|diagnos|improv|worse|effective\b|increas|decreas/i);
    }
    const headache = (await http().get(`/health/findings/${(await stored('headache')).id}/evidence`).set(her.auth).expect(200)).body;
    const tables = new Set(headache.supportingRecords.records.map((record: { table: string }) => record.table));
    // what was counted beside the headaches and divided at is shown too
    for (const table of ['SymptomEntry', 'CycleRecord', 'Medication', 'MedicationDoseLog']) expect(tables).toContain(table);
    expect(tables).not.toContain('LaboratoryResult');
    expect(headache.supportingRecords.counts).toEqual({ [of]: 6 });
  });
});
