import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionFeatureEngine } from '../src/modules/cross-condition/relationship/feature-engine.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * The cost of one feature run (M11.2 Stage C): a synthetic ten-year history of about 16,000 records and one approved
 * synthetic relationship that asks for every kind of feature, including a window around another input with thousands of
 * anchors. The bound is generous; the measured figures are printed and recorded in the stage record.
 */
describe('Cross-condition feature engine: cost of a long history (e2e, M11.2 Stage C)', () => {
  const START = Date.UTC(2016, 6, 1);
  const DAY = 86_400_000;
  const DAYS = 3650;
  const reason = 'M11.2 e2e synthetic fixture';
  const key = `e2e-m112c-${randomUUID().slice(0, 8)}`;

  let app: INestApplication;
  let prisma: PrismaService;
  let engine: CrossConditionFeatureEngine;
  let userId: string;
  let policyId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    engine = app.get(CrossConditionFeatureEngine);
    const http = () => request(app.getHttpServer());
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
        status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
      },
    })).id;
    const created = await createVerifiedAccount(app, prisma);
    userId = created.userId;
    await http().post('/consent/grant').set({ Authorization: `Bearer ${(await login(app, created)).accessToken}` }).send({ policyId, accepted: true }).expect(201);

    const author: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112c-author');
    const approver: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm112c-approver');
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const of = 'symptoms.headache';
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic cost measurement', requiredInputs: ['cycles', of, 'medication-doses'], method: 'Synthetic',
      rationale: 'Synthetic', limitations: 'Synthetic', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [
        { type: 'cycle-position', of }, { type: 'cycle-phase', of, lutealDays: 12, periovulatoryDays: 3 },
        { type: 'event-window', of, around: 'period-start', daysBefore: 2, daysAfter: 2 },
        { type: 'event-window', of: 'medication-doses', around: of, daysBefore: 1, daysAfter: 1 },
        { type: 'series', of, per: 'month' }, { type: 'series', of, per: 'cycle' },
      ], episodeFreeDays: 1, analyses: [
        { type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 5, coverage: { minOutsideShare: 0.01, minOutsideToInside: 0.01 }, halves: { minCycles: 1 } },
        { type: 'exposure', of, window: { daysBefore: 2, daysAfter: 2 }, alpha: 0.05, minEvents: 5, coverage: { minOutsideShare: 0.01, minOutsideToInside: 0.01 }, halves: { minCycles: 1 } },
        { type: 'frequency', of, per: 'cycle' }, { type: 'over-time', of, per: 'month', measure: 'count' },
        { type: 'together', first: of, second: 'medication-doses', per: 'cycle', minPairs: 6 },
        { type: 'baseline', of, per: 'cycle', measure: 'count', recentPeriods: 3, spreadMultiple: 2, minSpread: 1, minHistory: 6, minRecent: 1 },
      ] },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body);
    await act(author, 'submit', { reason }).expect(200);
    await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);

    const p = { userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry };
    const onDay = (i: number) => new Date(START + i * DAY);
    const medication = await prisma.medication.create({ data: { ...p, name: 'Synthetic medication', startedOn: onDay(0), startedPrecision: 'DAY' } });
    const insert = async (model: 'symptomEntry' | 'medicationDoseLog' | 'cycleRecord', count: number, make: (i: number) => object) => {
      const delegate = prisma[model] as unknown as { createMany(args: { data: object[] }): Promise<{ count: number }> };
      for (let from = 0; from < count; from += 1000) await delegate.createMany({ data: Array.from({ length: Math.min(1000, count - from) }, (_, k) => make(from + k)) });
    };
    await insert('symptomEntry', 8000, (i) => ({ ...p, name: 'Headache', termVocabulary: 'symptom', termCode: 'HEADACHE', termDisplay: 'Headache', termVersion: 1, termMapping: 'MAPPED', startedOn: onDay(i % DAYS), startedPrecision: 'DAY' }));
    await insert('medicationDoseLog', 8000, (i) => ({ ...p, medicationId: medication.id, status: 'TAKEN', takenAt: new Date(START + (i % DAYS) * DAY + 9 * 3_600_000) }));
    await insert('cycleRecord', 125, (i) => ({ ...p, periodStart: onDay(i * 29), periodEnd: onDay(i * 29 + 4) }));
  }, 300_000);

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
  }, 120_000);

  it('computes every feature over ten years in seconds', async () => {
    const window = { from: '2016-07-01', to: '2026-06-30' };
    const timings: number[] = [];
    let size = 0;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      // evaluated today: a relationship is not in effect before the day it was approved
      const result = await engine.compute(userId, window, new Date().toISOString().slice(0, 10));
      timings.push(performance.now() - started);
      if (result.status !== 'OK') throw new Error(JSON.stringify(result));
      const mine = result.results.find((item) => item.relationship.key === key);
      if (mine?.status !== 'RAN') throw new Error(JSON.stringify(mine));
      expect(mine.features.features).toHaveLength(6);
      expect(mine.analyses.map((item) => item.status)).toEqual(Array(6).fill('DONE'));
      size = JSON.stringify(mine).length;
    }
    process.stdout.write(`CXI-ENGINE records=16125 analyses=6 run_ms=${timings.map(Math.round).join('/')} result_mb=${(size / 1e6).toFixed(1)}\n`);
    expect(Math.min(...timings)).toBeLessThan(15_000);
  }, 600_000);
});
